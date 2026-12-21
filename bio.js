/****************************************************
 * 👆 Nexora — الدخول بالبصمة / Face ID (التطبيق المتثبت)
 * ملف جديد في ريبو nexora-app جنب index.html
 * بيتحمّل من index.html بسطر واحد:  <script src="bio.js"></script>
 *
 * البصمة لازم تشتغل هنا (الصفحة الخارجية) مش جوه صفحة جوجل،
 * لأن جوجل مش بيسمح بالبصمة جوه الـ iframe بتاعه.
 * صفحة الدخول (Login.html) بتكلّم الملف ده بـ postMessage، والسيرفر (Passkey.gs) هو اللي بيتأكد.
 ****************************************************/
(function () {
  'use strict';

  var KEY = 'nx_bio';                       // اللي بيتحفظ على الجهاز: مين مفعّل (مفيش أسرار هنا)
  var ASK_AGAIN_DAYS = 30;                  // لو داس "مش دلوقتي" نسأله تاني بعد كام يوم
  var CHALLENGE_MS = 4 * 60 * 1000;         // كود التحدي بيتجدد كل 4 دقايق (السيرفر بيقبله 5)

  var supported = !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
  var platformOk = false;                   // في بصمة / وش على الجهاز ده؟
  var loginSrc = null, loginOrigin = '';    // صفحة الدخول اللي جوه
  var challenge = null, challengeAt = 0;
  var busy = false;

  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY) || '{}'); s.creds = s.creds || []; s.later = s.later || {}; delete s.declined; return s; }
    catch (e) { return { creds: [], later: {} }; }
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  function okOrigin(o) {
    return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.googleusercontent\.com$/.test(o) || o === 'https://script.google.com';
  }
  function send(msg) {
    if (loginSrc) { try { loginSrc.postMessage(msg, loginOrigin); } catch (e) {} }
  }

  /* ---------- base64url ---------- */
  function toB64u(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64u(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function deviceLabel() {
    var ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return 'آيفون';
    if (/iPad/.test(ua)) return 'آيباد';
    if (/Android/.test(ua)) return 'أندرويد';
    if (/Windows/.test(ua)) return 'ويندوز';
    if (/Mac/.test(ua)) return 'ماك';
    return 'جهاز';
  }

  /* ---------- الشاشة (فوق التطبيق) ---------- */
  var css =
    '#nxBio{position:fixed;inset:0;z-index:99999;display:none;align-items:center;justify-content:center;' +
    'background:rgba(8,12,22,.96);font-family:Tahoma,Arial,sans-serif;direction:rtl;color:#fff}' +
    '#nxBio .bx{width:min(340px,88vw);text-align:center;padding:28px 22px;border-radius:22px;background:#1a1420;border:1px solid #33283a}' +
    '#nxBio .lg{font-size:22px;font-weight:bold;margin-bottom:6px}#nxBio .lg b{color:#f07c1f}' +
    '#nxBio .tx{color:#cfd2da;font-size:14px;line-height:1.7;margin:10px 0 18px}' +
    '#nxBio .fp{font-size:54px;line-height:1;margin:8px 0 4px}' +
    '#nxBio button{display:block;width:100%;border:0;border-radius:14px;padding:14px;font-size:16px;font-family:inherit;cursor:pointer;margin-top:10px}' +
    '#nxBio .go{background:#f07c1f;color:#fff;font-weight:bold}#nxBio .go:disabled{opacity:.6}' +
    '#nxBio .no{background:transparent;color:#9aa3b5;font-size:14px}' +
    '#nxBio .er{color:#f87171;font-size:13px;min-height:18px;margin-top:10px}';
  var box, elTitle, elText, elGo, elNo, elErr, mode = '';

  function ui() {
    if (box) return;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    box = document.createElement('div'); box.id = 'nxBio';
    box.innerHTML = '<div class="bx"><div class="lg"><b>Nexora</b> Ad</div><div class="fp">👆</div>' +
      '<div class="tx"></div><button class="go"></button><button class="no"></button><div class="er"></div></div>';
    document.body.appendChild(box);
    elText = box.querySelector('.tx'); elGo = box.querySelector('.go');
    elNo = box.querySelector('.no'); elErr = box.querySelector('.er');
    elGo.addEventListener('click', function () { mode === 'login' ? doLogin() : doRegister(); });
    elNo.addEventListener('click', function () {
      if (mode === 'offer') {
        // "مش دلوقتي" بيتحسب بس لو مجرّبش يفعّل — لو التفعيل وقع مش بنأجّل 30 يوم
        if (!offer.tried) { var s = load(); s.later[offer.u] = Date.now(); save(s); }
        clearTimeout(saveTimer);
        send({ nxBio: 'skipped' });
      }
      hide();
    });
  }
  function show(m, text, go, no) {
    ui(); mode = m; elText.textContent = text; elGo.textContent = go; elNo.textContent = no;
    elErr.textContent = ''; elGo.disabled = false; box.style.display = 'flex';
  }
  function hide() { if (box) box.style.display = 'none'; mode = ''; busy = false; }
  function err(t) { if (box) { elErr.textContent = t; elGo.disabled = false; } busy = false; }

  /* ---------- الدخول بالبصمة ---------- */
  function showLogin() {
    var s = load();
    if (!supported || !platformOk || !s.creds.length || !challenge) return;
    show('login', 'ادخل بالبصمة أو الوش بدل الباسورد', '👆 ادخل بالبصمة', 'ادخل بالباسورد');
  }

  function doLogin() {
    if (busy) return;
    var s = load();
    if (!challenge || Date.now() - challengeAt > CHALLENGE_MS + 50000) { err('ثانية واحدة وجرّب تاني'); send({ nxBio: 'refresh' }); return; }
    busy = true; elGo.disabled = true; elErr.textContent = '';
    var ch = challenge; challenge = null;          // كل كود بيتستخدم مرة واحدة
    navigator.credentials.get({
      publicKey: {
        challenge: fromB64u(ch.challenge),
        rpId: ch.rpId,
        timeout: ch.timeout || 60000,
        userVerification: 'required',
        allowCredentials: s.creds.map(function (c) { return { type: 'public-key', id: fromB64u(c.id) }; })
      }
    }).then(function (cred) {
      var r = cred.response, id = toB64u(cred.rawId);
      var mine = s.creds.filter(function (c) { return c.id === id; })[0];
      send({ nxBio: 'assertion', data: {
        id: id,
        clientDataJSON: toB64u(r.clientDataJSON),
        authenticatorData: toB64u(r.authenticatorData),
        signature: toB64u(r.signature),
        userHandle: r.userHandle && r.userHandle.byteLength ? toB64u(r.userHandle) : '',
        u: mine ? mine.u : ''
      } });
      elErr.textContent = 'بيتأكد...';
    }).catch(function (e) {
      send({ nxBio: 'refresh' });
      err(e && e.name === 'NotAllowedError' ? 'اتلغت — دوس تاني أو ادخل بالباسورد' : 'البصمة مشتغلتش — ادخل بالباسورد');
    });
  }

  /* ---------- تفعيل البصمة بعد الدخول بالباسورد ---------- */
  var offer = null, saveTimer = 0;
  function showOffer(o) {
    // تجربة تانية بكود جديد بعد ما الحفظ وقع: نفس الشاشة، الزرار يرجع يشتغل
    if (o.retry && offer && mode === 'offer') {
      offer.opts = o.opts; offer.used = false;
      busy = false; elGo.disabled = false; elGo.textContent = '👆 جرّب تاني'; elErr.textContent = '';
      return;
    }
    var s = load();
    var laterAt = s.later[o.u] || 0;
    var has = s.creds.some(function (c) { return c.u === o.u; });
    if (!supported || !platformOk || has || Date.now() - laterAt < ASK_AGAIN_DAYS * 864e5) { send({ nxBio: 'skipped' }); return; }
    offer = { u: o.u, opts: o.opts, used: false, tried: false };
    show('offer', 'تحب تدخل بالبصمة أو الوش على الجهاز ده المرة الجاية بدل الباسورد والكود؟', '👆 فعّل البصمة', 'مش دلوقتي');
    send({ nxBio: 'offerShown' });       // صفحة الدخول تستنى براحتك من غير ما تدخل لوحدها
  }

  function doRegister() {
    if (busy || !offer) return;
    if (offer.used) {                    // الكود القديم اتستخدم → نطلب واحد جديد
      busy = true; elGo.disabled = true; elErr.textContent = 'ثانية...';
      send({ nxBio: 'needOffer' });
      return;
    }
    busy = true; elGo.disabled = true; elErr.textContent = '';
    offer.tried = true;
    var o = offer.opts;
    navigator.credentials.create({
      publicKey: {
        challenge: fromB64u(o.challenge),
        rp: o.rp,
        user: { id: fromB64u(o.user.id), name: o.user.name, displayName: o.user.displayName },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: (o.exclude || []).map(function (id) { return { type: 'public-key', id: fromB64u(id) }; }),
        attestation: 'none',
        timeout: o.timeout || 60000
      }
    }).then(function (cred) {
      send({ nxBio: 'created', data: {
        id: toB64u(cred.rawId),
        clientDataJSON: toB64u(cred.response.clientDataJSON),
        attestationObject: toB64u(cred.response.attestationObject),
        label: deviceLabel()
      } });
      offer.used = true;
      elErr.textContent = 'بيتحفظ...';
      // لو السيرفر مردّش خلال 30 ثانية منسيبكش متعلّق
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        if (mode !== 'offer') return;
        err('الحفظ اتأخر — دوس "جرّب تاني" أو "مش دلوقتي"');
        elGo.textContent = '👆 جرّب تاني';
      }, 30000);
    }).catch(function (e) {
      if (e && e.name === 'InvalidStateError') { err('البصمة متفعّلة على الجهاز ده قبل كده'); return; }
      err(e && e.name === 'NotAllowedError' ? 'اتلغت — دوس تاني أو "مش دلوقتي"' : 'مقدرناش نفعّل البصمة على الجهاز ده');
    });
  }

  /* ---------- الرسايل من صفحة الدخول ---------- */
  window.addEventListener('message', function (ev) {
    var m = ev.data;
    if (!m || typeof m !== 'object' || !m.nxBio || !okOrigin(ev.origin)) return;
    loginSrc = ev.source; loginOrigin = ev.origin;

    switch (m.nxBio) {
      case 'hello':          // صفحة الدخول ظهرت: نقولها الجهاز يدعم ولا لأ
        send({ nxBio: 'state', supported: supported && platformOk, enrolled: load().creds.map(function (c) { return c.u; }) });
        break;
      case 'challenge':      // كود تحدي جديد من السيرفر
        challenge = m.opts; challengeAt = Date.now();
        if (mode !== 'login' && mode !== 'offer' && m.show) showLogin();
        break;
      case 'loginFailed':
        if (m.forget) { var s0 = load(); s0.creds = s0.creds.filter(function (c) { return c.id !== m.forget; }); save(s0); }
        err(m.msg || 'البصمة مشتغلتش — ادخل بالباسورد');
        send({ nxBio: 'refresh' });
        break;
      case 'loggedIn':       // الدخول نجح
        hide();
        break;
      case 'offer':          // دخل بالباسورد: نعرض تفعيل البصمة
        showOffer(m);
        break;
      case 'registered':     // السيرفر حفظ البصمة
        clearTimeout(saveTimer);
        var s = load();
        s.creds = s.creds.filter(function (c) { return c.id !== m.id; });
        s.creds.push({ u: m.u, id: m.id, name: deviceLabel(), at: Date.now() });
        delete s.later[m.u];
        save(s);
        hide();
        break;
      case 'registerFailed':
        clearTimeout(saveTimer);
        err(m.msg || 'مقدرناش نفعّل البصمة');
        if (elGo) elGo.textContent = '👆 جرّب تاني';
        break;
      case 'hide':
        hide();
        break;
    }
  });

  if (supported && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
      .then(function (ok) { platformOk = !!ok; if (ok && loginSrc) send({ nxBio: 'state', supported: true, enrolled: load().creds.map(function (c) { return c.u; }) }); })
      .catch(function () { platformOk = false; });
  }

  // للتجربة من الكونسول: nxBioReset() بيمسح البصمة من الجهاز ده
  window.nxBioReset = function () { localStorage.removeItem(KEY); hide(); };
})();
