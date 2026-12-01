/* Kolaboradorf VE · Service worker de notificaciones push (Firebase Cloud Messaging)
   Vive APARTE de sw.js (la caché offline): usa su propio ámbito, así que no se pisan.
   Rutas relativas (./) para funcionar en GitHub Pages dentro de /kolaboradorf-ve/ */

var FIREBASE_CONFIG = {
  apiKey: "AIzaSyBzMXFLJhTuPSPdKGsVqCqfQRhP_NiGYBA",
  authDomain: "kolaboradorf-ve.firebaseapp.com",
  projectId: "kolaboradorf-ve",
  storageBucket: "kolaboradorf-ve.firebasestorage.app",
  messagingSenderId: "846070913325",
  appId: "1:846070913325:web:a26cdc0050ed5db0a6dba4"
};
var APP_ICON = './icon-192.png';
var APP_BADGE = './badge-96.png';
var IDB_NAME = 'kv-push';
var IDB_STORE = 'kv';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

/* Tema vigente que la app guardó en IndexedDB (el service worker no tiene acceso al DOM ni a localStorage) */
function readTheme() {
  return new Promise(function (resolve) {
    var done = false, finish = function (v) { if (!done) { done = true; resolve(v || null); } };
    setTimeout(function () { finish(null); }, 1500);
    try {
      var rq = indexedDB.open(IDB_NAME, 1);
      rq.onupgradeneeded = function () { try { rq.result.createObjectStore(IDB_STORE); } catch (e) {} };
      rq.onerror = function () { finish(null); };
      rq.onsuccess = function () {
        try {
          var db = rq.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) { db.close(); finish(null); return; }
          var g = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get('theme');
          g.onsuccess = function () { db.close(); finish(g.result); };
          g.onerror = function () { db.close(); finish(null); };
        } catch (e) { finish(null); }
      };
    } catch (e) { finish(null); }
  });
}

/* Muestra la notificación nativa del sistema con el ícono y el estilo del tema elegido por el administrador */
function showKvNotification(payload) {
  var data = (payload && payload.data) || {};
  var note = (payload && payload.notification) || {};
  var title = data.title || note.title || 'Kolaboradorf VE';
  var body = data.body || note.body || '';
  return readTheme().then(function (th) {
    var opts = {
      body: body,
      icon: (th && th.iconDataUrl) || data.icon || note.icon || APP_ICON,
      badge: (th && th.badgeDataUrl) || data.badge || APP_BADGE,
      vibrate: [200, 100, 200],
      tag: data.tag || ('kv-' + (data.id || Date.now())),
      renotify: true,
      timestamp: Date.now(),
      data: {
        url: data.url || './',
        color: (th && th.primaryColor) || data.color || '#dc2626',
        theme: (th && th.themeName) || ''
      },
      actions: [{ action: 'open', title: 'Abrir' }]
    };
    return self.registration.showNotification(title, opts);
  });
}

/* a) Segundo plano / app cerrada.
   Con el SDK de Firebase se usa onBackgroundMessage; si el SDK no se pudiera descargar, un manejador 'push' propio hace lo mismo. */
var sdkReady = false;
try {
  importScripts(
    'https://www.gstatic.com/firebasejs/9.22.2/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/9.22.2/firebase-messaging-compat.js'
  );
  firebase.initializeApp(FIREBASE_CONFIG);
  firebase.messaging().onBackgroundMessage(function (payload) { return showKvNotification(payload); });
  sdkReady = true;
} catch (err) { sdkReady = false; }

if (!sdkReady) {
  self.addEventListener('push', function (event) {
    var payload = {};
    try { payload = event.data ? event.data.json() : {}; } catch (e) { try { payload = { data: { body: event.data.text() } }; } catch (e2) { payload = {}; } }
    event.waitUntil(showKvNotification(payload));
  });
}

/* Al tocar la notificación: enfocar la PWA si ya está abierta o abrirla */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var d = event.notification.data || {};
  var target = new URL(d.url || './', self.location.href).href;
  var base = new URL('./', self.location.href).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].url.indexOf(base) === 0 && 'focus' in list[i]) return list[i].focus();
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : null;
    })
  );
});
