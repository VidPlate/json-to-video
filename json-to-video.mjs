#!/usr/bin/env node
// JSON in, MP4 links out. render.json is the body of POST /renders for one of your own VidMotion templates.
//
//   node json-to-video.mjs render.json                    print the MP4 download links
//   node json-to-video.mjs render.json --download outputs  also save the files
//
// Node 18+, no dependencies (global fetch). Key from VIDPLATE_API_KEY.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

export const DEFAULT_BASE_URL = 'https://api.vidplate.app/v1'
const FINAL = new Set(['completed', 'failed', 'cancelled', 'expired'])

export class VidPlateApiError extends Error {
    constructor(status, error = {}) {
        super(`${status} ${error.code ?? ''}: ${error.message ?? 'request failed'} (request ${error.request_id ?? 'unknown'})`)
        this.status = status
        this.code = error.code
        this.errors = error.errors
    }
}

export function api({ apiKey, baseUrl = DEFAULT_BASE_URL, fetchImpl = fetch }) {
    if (!apiKey) throw new Error('Set VIDPLATE_API_KEY to a vpk_test_... or vpk_live_... key.')
    return async function call(method, path, { body, idempotencyKey } = {}) {
        const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
        if (body !== undefined) headers['Content-Type'] = 'application/json'
        if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
        const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new VidPlateApiError(res.status, json.error)
        return json
    }
}

/** Reads render.json. VIDPLATE_TEMPLATE_ID, when set, replaces template_id, so the file can be shared without IDs. */
export async function loadRenderJson(file, env = process.env) {
    const body = JSON.parse(await readFile(file, 'utf8'))
    if (env.VIDPLATE_TEMPLATE_ID) body.template_id = env.VIDPLATE_TEMPLATE_ID
    if (!body.template_id || !String(body.template_id).startsWith('tpl_') || body.template_id === 'tpl_REPLACE_ME') {
        throw new Error('Put your template ID in render.json (template_id) or set VIDPLATE_TEMPLATE_ID. GET /templates lists them.')
    }
    if (!Array.isArray(body.outputs) || body.outputs.length === 0) throw new Error('render.json needs an outputs array: [{ "format": "...", "duration_seconds": ... }].')
    return body
}

/** The same file gives the same key, so running it twice within 24 hours returns the first render, not a second one. */
export const idempotencyKeyFor = (body) => `json-to-video-${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 32)}`

export async function run(argv = process.argv.slice(2), env = process.env, { log = console.log, fetchImpl = fetch, intervalMs = 3000, timeoutMs = 15 * 60_000 } = {}) {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { download: { type: 'string' }, 'new-key': { type: 'boolean', default: false } } })
    const file = positionals[0] ?? 'render.json'
    const call = api({ apiKey: env.VIDPLATE_API_KEY, baseUrl: env.VIDPLATE_API_BASE_URL || DEFAULT_BASE_URL, fetchImpl })
    const body = await loadRenderJson(file, env)

    const estimate = await call('POST', '/renders/estimate', { body })
    log(`Valid. ${estimate.output_count} output(s); ${estimate.routing?.nodes_online ?? 0} Browser Node(s) online.`)

    const key = values['new-key'] ? `json-to-video-${randomUUID()}` : idempotencyKeyFor(body)
    let render = await call('POST', '/renders', { body, idempotencyKey: key })
    log(`Render ${render.id}: ${render.status}`)

    const deadline = Date.now() + timeoutMs
    while (!FINAL.has(render.status)) {
        if (Date.now() > deadline) throw new Error(`Still ${render.status} after ${timeoutMs / 1000} seconds. Is a Browser Node online?`)
        await new Promise((resolve) => setTimeout(resolve, intervalMs))
        render = await call('GET', `/renders/${render.id}`)
        log(`  ${render.status}${render.waiting_reason ? ` (${render.waiting_reason})` : ''}`)
    }
    if (render.status !== 'completed') throw new Error(`Render ${render.id} ended as ${render.status}.`)

    const { data = [] } = await call('GET', `/renders/${render.id}/outputs?expires_in=3600`)
    const links = []
    for (const output of data) {
        log(`${output.file_name ?? output.id}: ${output.download_url}`)
        links.push(output.download_url)
        if (values.download) {
            await mkdir(values.download, { recursive: true })
            const res = await fetchImpl(output.download_url) // signed link: no Authorization header
            const target = join(values.download, basename(output.file_name ?? `${output.id}.mp4`))
            await writeFile(target, Buffer.from(await res.arrayBuffer()))
            log(`  saved ${target}`)
        }
    }
    return { render, outputs: data, links }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    run().catch((err) => {
        console.error(`Error: ${err.message}`)
        for (const e of err.errors ?? []) console.error(`  ${e.param}: ${e.message}`)
        process.exitCode = 1
    })
}
