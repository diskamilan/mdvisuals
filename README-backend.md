# Shared photo storage

The site photo editor is backed by the `mdvisuals` Worker and the private R2 bucket `mdvisuals-site-media`.

- `worker.mjs` validates Cloudflare Access tokens for `/admin*`, stores uploaded image files in R2, and stores public slot assignments in `metadata/site-photo-settings.json`.
- `/api/site-photos` returns the public slot map with no cache. The homepage and category pages load those assignments from the Worker.
- `/media/*` serves the selected public portfolio images from R2.
- `wrangler.jsonc` configures the Worker, static website assets, Access issuer/audience, and R2 binding.
- The Access app must keep an Allow policy restricted to Milan and protect the `mdvisuals.diskamilan.workers.dev/admin*` path.

Uploads support JPEG, PNG, WebP, and AVIF, up to 25 MB per image. To deploy this version, first enable R2 billing in Cloudflare, create the Standard storage bucket `mdvisuals-site-media`, then deploy the GitHub `main` branch. R2 currently includes 10 GB-month of Standard storage, 1 million Class A operations, and 10 million Class B operations each month; usage above those allowances is billed. Internet egress is free. See [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/).
