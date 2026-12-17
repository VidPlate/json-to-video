# JSON to video with the VidPlate API

JSON in, MP4 links out. `render.json` is the body of `POST /renders` for one of **your own** VidMotion video templates: the template ID, the field values and the outputs you want. `json-to-video.mjs` checks it (`POST /renders/estimate`), creates the render, waits for it and prints the signed MP4 download links. Add `--download outputs` to save the files too.

One file, Node 18 or newer, no dependencies (it uses the global `fetch`).

## Prerequisites

- A VidPlate API account. The [Sandbox](https://vidplate.app/developers/docs/sandbox) is free for 30 days with no card: 1 video and 1 static template, 50 watermarked renders and 10 video minutes in total.
- A **Browser Node** online: a Windows or Mac computer with a graphics card, signed in at `https://vidplate.app/render-node` in Chrome or Edge with a node login from the console, tab left open. Renders run on it; with none online a render waits as `waiting_for_node`. See [Set up a Browser Node](https://vidplate.app/developers/docs/browser-nodes).
- A **test key** (`vpk_test_...`). Server side only: the API refuses browser requests.
- A video template of your own (every workspace has the Feature Drop starter). VidPlate does not supply templates: you design them in VidMotion and choose which fields the API can fill.

## Write render.json

```sh
cp render.example.json render.json
```

Fill in:

- `template_id`: from `GET /templates`. Or leave the placeholder and set `VIDPLATE_TEMPLATE_ID`.
- `fields`: one value per field of your template, by field name. Text is a string, a colour is `#RRGGBB`, an image or video is `{ "upload_id": "upl_..." }` from `POST /uploads`. The full list is in `GET /templates/{template_id}/versions/{version}/schema`.
- `outputs`: one entry per file, each with a `format` key from the schema and a `duration_seconds` the version offers. Up to 8. Optional settings per output: `resolution`, `fps`, `codec`, `quality`, `max_file_size_mb` or a platform `preset` such as `tiktok` or `reels`. See [Output settings](https://vidplate.app/developers/docs/output-settings).

`render.json` is in `.gitignore`, so your IDs stay out of the repo.

## Run

```sh
export VIDPLATE_API_KEY=vpk_test_...            # or: node --env-file=.env ... (Node 20.6+)
node json-to-video.mjs render.json
node json-to-video.mjs render.json --download outputs
```

| Variable | Notes |
| --- | --- |
| `VIDPLATE_API_KEY` | Required. `vpk_test_...` or `vpk_live_...` |
| `VIDPLATE_API_BASE_URL` | Optional. Default `https://api.vidplate.app/v1` |
| `VIDPLATE_TEMPLATE_ID` | Optional. Replaces `template_id` in the file |

Expected output (IDs and links will differ):

```
Valid. 1 output(s); 1 Browser Node(s) online.
Render rnd_6729c0a1b2c3d4e5f6a7b8f2: queued
  rendering
  completed
my-first-render-story_9x16.mp4: https://<bucket>.s3.eu-west-2.amazonaws.com/...?X-Amz-...
```

The `Idempotency-Key` is a hash of the file, so running the same file again within 24 hours returns the first render instead of making (and counting) a second one. Change the file, or pass `--new-key`, for a fresh render. A schema problem stops at the estimate and lists every field at fault.

## Test (offline)

```sh
npm test
```

The tests run the script against a local mock of the API (`test/mock-vidplate.mjs`, response shapes from the OpenAPI document). They never call the real API.

## Links

- Guide: https://vidplate.app/developers/docs/generate-video-from-json
- Docs: https://vidplate.app/developers/docs
- API reference: https://vidplate.app/developers/docs/reference
- OpenAPI: https://api.vidplate.app/v1/openapi.json

MIT licence. See `LICENSE`.
