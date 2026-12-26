/*
 * Where the app on the home screen starts (#980, D387, docs/code/28-guest-app.md): straight on to
 * the booking or the plan the guest put there, while it lasts, else the home page. A static file the
 * service worker precaches, so it opens with no signal. It reads one note kept on this phone
 * (`senchi:pocket`, usePocket) and only ever goes to a plan or a booking of ours: the pattern is
 * POCKET_TO in layers/themes/shared/utils/keepOnPhone.ts, and a unit test keeps the two the same.
 */
(function () {
  var to = '/?source=app'
  try {
    var p = JSON.parse(localStorage.getItem('senchi:pocket') || 'null')
    if (p && typeof p.to === 'string' && /^\/(?:plan\/[a-z0-9-]{1,60}(?:\?own=[a-z]{1,20})?|booking\/[A-Z0-9-]{4,20}\?token=[\w.%-]{1,200})$/.test(p.to) && /^\d{4}-\d{2}-\d{2}$/.test(p.until) && p.until >= new Date().toISOString().slice(0, 10)) to = p.to
  }
  catch (e) { /* storage off, or a note I can't read: the home page */ }
  location.replace(to)
})()
