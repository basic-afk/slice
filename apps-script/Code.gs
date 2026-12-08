/**
 * Slice helper for the "Slice – Revolut" Google Sheet (Apps Script web app).
 * Adds three things to your existing script, without breaking the Revolut Shortcut:
 *   1. GET  ?action=revolut&token=…   → your transactions as JSON (Money tab, balance, weekly budget)
 *   2. GET  ?action=ics&token=…&url=… → fetches a calendar link for Slice (iPhone / KU Leuven calendars block browsers)
 *   3. GET  ?action=cordel&token=…    → days you finished a Cordel lesson (Cordel leaves "cordel-done-…" files in Drive)
 *   5. GET  ?action=inbox&token=…     → files Claude chats leave in Drive ("slice-inbox-….json"): food, weight,
 *                                        workouts. Slice logs each file once.
 *   4. POST {kind:"slice-sync"}        → saves your NON-private notes to a sheet tab "Slice notes" + a Drive file
 *                                        "slice-notes.json" (folder "Slice") so Claude can read them.
 * SETUP (needs a computer, see Slice notes):
 *   a) Rename your current function doPost(e) to handleRevolut_(e)  (keep its code as it is).
 *   b) Paste this whole file below it. Change SECRET to your own word.
 *   c) Deploy → Manage deployments → Edit → Version: New version → Deploy (same URL stays).
 *   d) In Slice: Settings → Connections → paste the web app URL and the same secret word.
 */
const SECRET = 'change-me';
const SHEET_NAME = null; // null = first tab (where the Shortcut writes)

function doGet(e) {
  const p = e.parameter || {};
  if (p.token !== SECRET) return json_({ error: 'wrong secret word' });
  if (p.action === 'revolut') {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
    const v = sh.getDataRange().getValues(), head = v.shift().map(String);
    const col = n => head.findIndex(h => h.toLowerCase() === n);
    const rows = v.filter(r => r[col('amount')] !== '' && r[col('store')] !== '').map(r => ({
      time: r[col('time')] instanceof Date ? r[col('time')].toISOString() : String(r[col('time')]),
      store: r[col('store')], amount: Number(r[col('amount')]), balance: r[col('balance')] === '' ? '' : Number(r[col('balance')]), place: r[col('place')] || ''
    }));
    return json_({ rows: rows.reverse().slice(0, 500) });
  }
  if (p.action === 'cordel') {
    const since = new Date(Date.now() - 60 * 864e5), out = {};
    const it = DriveApp.searchFiles("title contains 'cordel-done-' and trashed = false and modifiedDate > '" + since.toISOString() + "'");
    while (it.hasNext()) { const m = it.next().getName().match(/cordel-done-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})/); if (m && (!out[m[1]] || out[m[1]] > m[2] + ':' + m[3])) out[m[1]] = m[2] + ':' + m[3]; }
    return json_({ days: out });   // { "2026-12-06": "21:14", ... } first lesson time per day
  }
  if (p.action === 'inbox') {
    const since = new Date(Date.now() - 14 * 864e5), out = [];
    const it = DriveApp.searchFiles("title contains 'slice-inbox-' and trashed = false and modifiedDate > '" + since.toISOString() + "'");
    while (it.hasNext()) { const f = it.next(); try { out.push({ id: f.getId(), name: f.getName(), created: f.getDateCreated().toISOString(), data: JSON.parse(f.getBlob().getDataAsString()) }); } catch (err) {} }
    return json_({ files: out });
  }
  if (p.action === 'ics' && /^https:\/\//.test(p.url || '')) {
    const txt = UrlFetchApp.fetch(p.url, { muteHttpExceptions: true }).getContentText();
    return ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.TEXT);
  }
  return json_({ ok: true });
}

function doPost(e) {
  let body = null; try { body = JSON.parse(e.postData.contents); } catch (err) {}
  if (body && body.kind === 'slice-sync') {
    if (body.token !== SECRET) return json_({ error: 'wrong secret word' });
    const data = body.data; // already without private notes (filtered in the app)
    const folders = DriveApp.getFoldersByName('Slice'), folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('Slice');
    const files = folder.getFilesByName('slice-notes.json'), text = JSON.stringify(data, null, 1);
    if (files.hasNext()) files.next().setContent(text); else folder.createFile('slice-notes.json', text, MimeType.PLAIN_TEXT);
    return json_({ ok: true });
  }
  return handleRevolut_(e); // your existing Revolut Shortcut code
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
