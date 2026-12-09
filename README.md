# Study Personal OS — 104-Day Tracker

A Material Design 3 Personal Operating System for tracking **1,137 topics/lectures** (**386h 20m**) across **6 subjects** (`DSA`, `OOPS`, `Operating System`, `Computer Networks`, `LLD`, `DBMS`), synced 2-way between **Google Sheets** and a **Vercel Web App**.

## Project Structure

```text
DSA/
├── apps-script/
│   └── build_personal_os.gs   # Google Apps Script (builds Sheet + 2-way JSON API)
└── web/                       # Vercel-ready Material 3 Web App (Apache ECharts 5)
    ├── index.html
    ├── styles.css
    ├── app.js
    ├── curriculum.json
    └── vercel.json
```

## Setup

### 1. Google Sheet + Apps Script
1. Open [sheets.new](https://sheets.new) → **Extensions → Apps Script**.
2. Paste `apps-script/build_personal_os.gs`, save, and run `createPersonalOS`.
3. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*) and copy the `/exec` URL.

### 2. Deploy Web App to Vercel (No GitHub Required)
```bash
cd web
npx vercel --prod
```
Open your Vercel URL → **Connect Sheet** → paste your `/exec` URL for permanent 2-way sync.
