// TTS Google bridge (Google Apps Script, runs as Sher's Google account).
// tts-api (Cloudflare) sends Gmail and Calendar requests here.
// SETUP: put your secret in Project Settings > Script properties as TTS_SECRET.
// Never paste the secret into this file.

function doPost(e) {
  var out;
  try {
    var b = JSON.parse(e.postData.contents || '{}');
    var secret = PropertiesService.getScriptProperties().getProperty('TTS_SECRET');
    if (!secret || b.key !== secret) throw new Error('Wrong or missing TTS_SECRET');
    out = { result: run(b.tool, b.input || {}) };
  } catch (err) {
    out = { error: { code: 'tool_error', message: String(err && err.message || err) } };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function run(tool, inp) {
  if (tool === 'create_draft') {
    var to = (inp.to || []).join(',');
    var d = GmailApp.createDraft(to, inp.subject || '', inp.body || '');
    return { draftId: d.getId(), viewUrl: 'https://mail.google.com/mail/#drafts?compose=' + d.getMessage().getId() };
  }
  if (tool === 'create_event') {
    var p = function (s) { return Utilities.parseDate(String(s).slice(0, 19), 'Europe/London', "yyyy-MM-dd'T'HH:mm:ss"); };
    var ev = CalendarApp.getDefaultCalendar().createEvent(inp.summary || 'TTS job', p(inp.startTime), p(inp.endTime),
      { location: inp.location || '', description: inp.description || '' });
    return { eventId: ev.getId() };
  }
  throw new Error('Unknown tool ' + tool);
}

// Run this once from the editor to approve Gmail + Calendar access.
function authorise() {
  GmailApp.getDrafts();
  CalendarApp.getDefaultCalendar();
}
