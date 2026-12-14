# SetGo AI Coach Worker

Keep the deployed Worker name to preserve saved /coach URLs. The Worker uses the Gemini Interactions API.

## Switch the existing Worker

1. Create a Gemini API key at https://aistudio.google.com/apikey.
2. In Cloudflare Workers & Pages, verify that the Worker matches the host in
   SetGo > More > AI Coach. Set GEMINI_API_KEY as a **Secret** on that Worker.
   Keep it out of the app, repository, chat, and wrangler.toml.
3. Verify the existing production name in the Cloudflare dashboard and check
   origin settings and model in wrangler.toml. Preserve custom routes and access rules.
   Restrict usage at the edge and set API quotas. CORS alone cannot limit callers.
4. From the repository root, deploy to the verified Cloudflare account.

~~~powershell
cd workers/ai-coach
$workerName = Read-Host 'Existing production Worker name from Cloudflare'
if ([string]::IsNullOrWhiteSpace($workerName)) { throw 'Missing Worker name' }
npx wrangler deploy --name $workerName
~~~

For CLI secret entry, run `npx wrangler secret put GEMINI_API_KEY --name $workerName` before deploying.
Use the interactive prompt. The model can be changed with GEMINI_MODEL.

## Verify

POST a synthetic context before using real workout data. In PowerShell:

~~~powershell
Invoke-RestMethod -Method Post -Uri 'https://<worker-host>/coach' -ContentType 'application/json' -Body '{"locale":"ko","recommendation":"keep_plan"}'
~~~

Check action, confidence, summaryKo, summaryEn, adjustments and warnings.
Check X-SetGo-Model and verify the request in Gemini usage, then test Today > AI Coach. No URL change
is needed for the same Worker.
