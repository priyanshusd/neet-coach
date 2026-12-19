# NEET Coach: personal NEET prep analyser

Photograph a test paper with your marked answers, add the answer key, and the app:

- reads every question and your marked answer (Gemini AI, free tier), then lets you confirm anything unclear
- scores it (+4/−1, editable) and shows KPIs: accuracy, attempt rate, marks lost to negatives, easy questions wrong, marks left on the table, score without negatives, and the gap to your **650+** target
- breaks marks lost and trends down by **Subject → Division → Chapter → Topic → Concept/formula**
- finds **recurring mistakes**: your own mistake tags, AI error patterns, habits that repeat in the same chapter, and weak spots that come back across tests
- writes **memory cards** (formula / concept / trap / NCERT fact) from every wrong or skipped question, with spaced repetition (1 → 3 → 7 → 17 … days)
- schedules **topic revision** (1-3-7-14-30 days) and can generate an AI **7-day improvement plan**

Works on phone and laptop, synced through Netlify's free storage, protected by a passcode.

---

## 1. Deploy to Netlify (one time, ~10 minutes)

You need: a free Netlify account (https://app.netlify.com/signup) and your Gemini API key.

### Option A: from this folder with the Netlify CLI (simplest)

Open a terminal in this folder (`NEET Prep`) and run:

```bash
npm install
npx netlify-cli login          # opens the browser: click "Authorize"
npx netlify-cli deploy --prod  # when asked, choose to create a NEW project/site, pick your team, name it e.g. neet-coach-<name>
```

Then add the two secrets (see step 2) and deploy once more:

```bash
npx netlify-cli deploy --prod
```

To publish future changes, run `npx netlify-cli deploy --prod` again.

### Option B: via GitHub (auto-deploys on every change)

1. Create a **private** repository on GitHub and push this folder to it (`.env` and `node_modules` are ignored automatically).
2. In Netlify: **Add new project → Import an existing project → GitHub →** pick the repo.
3. Leave the build settings as detected (publish directory `public`, functions `netlify/functions`). Click **Deploy**.

## 2. Add the secrets (required)

Netlify → your project → **Project configuration → Environment variables → Add a variable**:

| Key | Value |
|---|---|
| `GEMINI_API_KEY` | your key from https://aistudio.google.com/apikey |
| `APP_PASSCODE` | the passcode your sister will type to open the app (6+ characters) |

Optional:

| Key | Value |
|---|---|
| `NVIDIA_API_KEY` | strongly recommended backup: free key from https://build.nvidia.com (starts with `nvapi-`). Used automatically when Gemini's daily quota runs out. |
| `NVIDIA_MODEL` | NVIDIA vision model, default `nvidia/nemotron-3.5-super-vl-120b-a12b` |
| `AI_PROVIDER` | `auto` (default: Gemini first, NVIDIA as backup), `gemini` or `nvidia` |
| `GEMINI_MODEL` | model to try first. Default chain: `gemini-flash-latest` → `gemini-3-flash-preview` → `gemini-flash-lite-latest` (each has its own free daily allowance). |
| `GEMINI_MIN_GAP_MS` | gap between AI calls, default `4000` (keeps within free-tier per-minute limits) |

**After adding or changing variables, redeploy** (Deploys → Trigger deploy → Deploy project, or run `npx netlify-cli deploy --prod` again).

## 3. First run

1. Open your site URL (e.g. `https://neet-coach-xyz.netlify.app`) and enter the passcode.
2. ⚙️ **Settings → Test AI connection** should say ✅ Working.
3. Set the exam date and check the targets (default: 650/720 = Physics 150 + Chemistry 160 + Biology 340).
4. **＋ New test**: fill in the details, add the paper photos (and OMR photos if she used an OMR sheet), add the key (photo, PDF or pasted text), then tap **Read my paper**.
5. **Review**: yellow rows are unclear marks (e.g. two options ticked). Tap the right option, tag *why* each wrong answer was wrong, then **Save & analyse**. That creates the error analysis and memory cards.

### Add to the phone's home screen
- Android (Chrome): ⋮ menu → *Add to Home screen*
- iPhone (Safari): Share → *Add to Home Screen*

## Photo tips (accuracy depends on these)
- Paper flat, bright light, no shadow; one page per photo; all four corners visible.
- Dark pen marks read better than faint pencil.
- Mark answers clearly. If two options are ticked, the app flags them for review rather than guessing silently.
- If the paper is available as a PDF, upload the PDF and photograph only the marked answers/OMR.

## Free-tier limits & troubleshooting
- **Speed:** ~20–40 s per page. A full 180-question NEET paper (~25–30 pages) takes roughly 10–15 minutes. Processing runs on the server, so she can close the app and come back (Home → *Finish reviewing*).
- **Daily cap:** the free Gemini tier allows only a small number of requests per model per day (roughly 20). One page = one request, so a 30-page paper needs more than one model's allowance. The app moves to the next Gemini model, then to NVIDIA if `NVIDIA_API_KEY` is set.
- **"Paused" / "daily limit":** every free quota is used up. Gemini resets at midnight Pacific time (~1:30 pm IST). Tap **Resume**: pages already read are kept.
- **A page was misread or skipped:** on the review screen use *Edit tags / view photo* to check the original page, fix answers by tapping, or *＋ Questions* to add missing ones by hand.
- **"Wrong passcode" everywhere:** check `APP_PASSCODE` in Netlify and redeploy.
- **"GEMINI_API_KEY is not set":** add it in Netlify and redeploy.
- **Backups:** ⚙️ Settings → *Download backup* every few weeks.

## Privacy
- The AI keys and passcode live only in Netlify's environment variables, never in the browser code.
- Data is stored in a private Netlify Blobs store for this project only.
- On Gemini's free tier, Google may use submitted content to improve its models. Exam pages and answers are not sensitive, but keep this in mind.

---

## For developers

```
public/                  static app (no build step; plain ES modules)
  js/shared/             taxonomy (syllabus), scoring/KPIs/drill-down tree. Shared with the server.
  js/views/              screens: home, tests, newtest, review, report, insights, revise, plan, settings
netlify/functions/
  api.mjs                /api/* (tests, uploads, jobs, cards, settings, backup)
  process-background.mjs AI jobs (up to 15 min): read pages → OMR → key; analyse mistakes + cards; weekly plan
netlify/lib/             Gemini client, prompts + JSON schemas, Blobs storage, job runners
scripts/
  check.mjs              syntax check + unit tests   (npm run check)
  test-extract.mjs       try the AI page reader on local photos with your .env key
  make-icons.mjs         regenerates the PNG app icons
```

Local run: copy `.env.example` to `.env`, fill it in, then `npm install` and `npx netlify-cli dev`, then open http://localhost:8888.

Test the photo reader alone: `node scripts/test-extract.mjs page1.jpg page2.jpg` (prints the detected answers and confidence for each question).
