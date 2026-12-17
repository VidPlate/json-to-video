// Offline tests against a local mock of the API (test/mock-vidplate.mjs). No real API calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockVidPlate } from './mock-vidplate.mjs'
import { idempotencyKeyFor, run } from '../json-to-video.mjs'

async function renderJson(body) {
    const dir = await mkdtemp(join(tmpdir(), 'apix-kit-j2v-'))
    const file = join(dir, 'render.json')
    await writeFile(file, JSON.stringify(body))
    return { dir, file }
}

const body = { template_id: 'tpl_example', template_version: 'latest', fields: { HEADLINE: 'Hello' }, outputs: [{ format: 'story_9x16', duration_seconds: 10 }], external_id: 'demo-1' }

test('render.json in, MP4 links out, files downloaded', async () => {
    const mock = await startMockVidPlate()
    try {
        const { dir, file } = await renderJson(body)
        const lines = []
        const env = { VIDPLATE_API_KEY: mock.apiKey, VIDPLATE_API_BASE_URL: mock.baseUrl }
        const result = await run([file, '--download', join(dir, 'outputs')], env, { log: (l) => lines.push(l), intervalMs: 5 })
        assert.equal(result.render.status, 'completed')
        assert.equal(result.links.length, 1)
        assert.match(result.links[0], /\.mp4\?/)
        const saved = await readdir(join(dir, 'outputs'))
        assert.deepEqual(saved, ['demo-1-story_9x16.mp4'])
        assert.equal(await readFile(join(dir, 'outputs', saved[0]), 'utf8'), 'mock-file')

        const create = mock.requests.find((r) => r.method === 'POST' && r.path === '/v1/renders')
        assert.equal(create.headers['idempotency-key'], idempotencyKeyFor(body))
        const download = mock.requests.find((r) => r.path.startsWith('/files/'))
        assert.equal(download.headers.authorization, undefined, 'signed links are fetched without the API key')
    } finally {
        await mock.close()
    }
})

test('running the same file twice replays the first render (same Idempotency-Key)', async () => {
    const mock = await startMockVidPlate({ pollsUntilDone: 1 })
    try {
        const { file } = await renderJson(body)
        const env = { VIDPLATE_API_KEY: mock.apiKey, VIDPLATE_API_BASE_URL: mock.baseUrl }
        const first = await run([file], env, { log: () => {}, intervalMs: 5 })
        const second = await run([file], env, { log: () => {}, intervalMs: 5 })
        assert.equal(first.render.id, second.render.id)
        assert.equal(mock.renders.size, 1)
    } finally {
        await mock.close()
    }
})

test('VIDPLATE_TEMPLATE_ID replaces the placeholder; the placeholder alone is refused', async () => {
    const mock = await startMockVidPlate({ pollsUntilDone: 1 })
    try {
        const { file } = await renderJson({ ...body, template_id: 'tpl_REPLACE_ME' })
        const env = { VIDPLATE_API_KEY: mock.apiKey, VIDPLATE_API_BASE_URL: mock.baseUrl }
        await assert.rejects(run([file], env, { log: () => {} }), /VIDPLATE_TEMPLATE_ID/)
        const result = await run([file], { ...env, VIDPLATE_TEMPLATE_ID: 'tpl_from_env' }, { log: () => {}, intervalMs: 5 })
        assert.equal(result.render.template_id, 'tpl_from_env')
    } finally {
        await mock.close()
    }
})

test('a schema error from the API stops before anything is created', async () => {
    const mock = await startMockVidPlate()
    try {
        const { file } = await renderJson({ ...body, fields: { HEADLINE: 'x'.repeat(41) } })
        const env = { VIDPLATE_API_KEY: mock.apiKey, VIDPLATE_API_BASE_URL: mock.baseUrl }
        await assert.rejects(run([file], env, { log: () => {} }), /schema_validation_failed/)
        assert.equal(mock.renders.size, 0)
    } finally {
        await mock.close()
    }
})
