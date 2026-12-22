/*
 * 華色うつりにけりな ネイティブ用シム
 *
 * Capacitor（Androidアプリ）環境でのみ有効化され、通常のブラウザでは
 * 何もしない（従来動作をそのまま維持する）。
 * バンドラなし構成のため、プラグインは Capacitor.Plugins 経由で呼ぶ。
 *
 * 役割:
 *  1. Blobダウンロード（a[download] + URL.createObjectURL）を横取りし、
 *     Filesystemプラグインでドキュメントフォルダへ書き込む。
 *     Android WebViewでは通常のダウンロードが保存されないため。
 *  2. 外部URLへの window.open を Browserプラグインで開く。
 *     ただし連携先アプリ（ことば一撰／PSA／うつりに／エディタ）の
 *     GitHub Pages URLは、対応するカスタムスキームへ書き換えて
 *     相手アプリを直接開く。相手が未インストールならWeb版へ戻す。
 *  3. navigator.share / navigator.clipboard をプラグインへ寄せる。
 *  4. カスタムスキーム（lucia-utsurini://?text=...）で送られた文章を
 *     メイン入力欄へ入れて input イベントを発火する。
 */
(function () {
  'use strict';

  var Cap = window.Capacitor;
  if (!Cap || typeof Cap.isNativePlatform !== 'function' || !Cap.isNativePlatform()) {
    return; // ブラウザ環境: 何もしない
  }
  var Plugins = Cap.Plugins || {};
  var Filesystem = Plugins.Filesystem;
  var Share = Plugins.Share;
  var Browser = Plugins.Browser;
  var Clipboard = Plugins.Clipboard;
  var App = Plugins.App;

  var APP_NAME = '華色うつりにけりな';
  var OWN_SCHEME = 'lucia-utsurini';
  var INPUT_ID = 'input';
  var STORAGE_KEY = ''; // 空文字なら自動保存への直接反映なし
  var DEFAULT_FILENAME = 'output.txt';

  /* 連携先リポジトリ名 → カスタムスキーム */
  var SCHEME_MAP = {
    kotoba_issen: 'lucia-kotoba',
    PSA_kotonoha: 'lucia-psa',
    hana_utsurini: 'lucia-utsurini',
    kotonoha_editor: 'lucia-editor'
  };

  /* https://luciamcode.github.io/<repo>/?text=... を <scheme>://?text=... へ。
     連携先でなければ null を返す（従来通りブラウザで開く）。 */
  function rewriteToScheme(url) {
    var m = /^https:\/\/luciamcode\.github\.io\/([A-Za-z0-9_-]+)\/?(\?.*)?$/.exec(String(url));
    if (!m) return null;
    var scheme = SCHEME_MAP[m[1]];
    if (!scheme) return null;
    return scheme + '://' + (m[2] || '');
  }

  /* ---------- 画面内トースト ---------- */
  var toastEl = null;
  var toastTimer = null;
  function showToast(message, shareUri, shareTitle) {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () {
        showToast(message, shareUri, shareTitle);
      });
      return;
    }
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.setAttribute('role', 'status');
      toastEl.style.cssText =
        'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
        'z-index:9999;background:#22304f;color:#fff;border-radius:10px;padding:12px 14px;' +
        'box-shadow:0 8px 24px rgba(0,0,0,.35);font-size:14px;line-height:1.5;' +
        'display:flex;align-items:center;gap:10px;';
      document.body.appendChild(toastEl);
    }
    toastEl.innerHTML = '';
    var span = document.createElement('span');
    span.style.flex = '1';
    span.textContent = message;
    toastEl.appendChild(span);

    if (shareUri && Share && typeof Share.share === 'function') {
      var shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.textContent = '共有';
      shareBtn.style.cssText =
        'flex:none;background:#fff;color:#22304f;border:0;border-radius:8px;' +
        'padding:8px 14px;font-weight:700;min-height:40px;';
      shareBtn.addEventListener('click', function () {
        Share.share({ title: shareTitle || APP_NAME, files: [shareUri] }).catch(function () {
          /* キャンセル時は何もしない */
        });
      });
      toastEl.appendChild(shareBtn);
    }
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '閉じる';
    closeBtn.style.cssText =
      'flex:none;background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5);' +
      'border-radius:8px;padding:8px 12px;min-height:40px;';
    closeBtn.addEventListener('click', hideToast);
    toastEl.appendChild(closeBtn);

    toastEl.style.display = 'flex';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 10000);
  }
  function hideToast() {
    if (toastEl) toastEl.style.display = 'none';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = null;
  }

  /* ---------- 1. Blobダウンロードの横取り ---------- */
  function arrayBufferToBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function saveBlobAsFile(filename, blob) {
    var safeName = String(filename || DEFAULT_FILENAME).replace(/[\\/:*?"<>|]/g, '_');
    return blob.arrayBuffer().then(function (buffer) {
      return Filesystem.writeFile({
        path: safeName,
        data: arrayBufferToBase64(buffer),
        directory: 'DOCUMENTS',
        recursive: true,
      });
    }).then(function (result) {
      showToast('「' + safeName + '」をドキュメントフォルダに保存しました。', result && result.uri, safeName);
    }).catch(function (err) {
      showToast('保存に失敗しました: ' + (err && err.message ? err.message : err));
    });
  }

  if (Filesystem && typeof Filesystem.writeFile === 'function') {
    document.addEventListener('click', function (event) {
      var anchor = event.target && event.target.closest
        ? event.target.closest('a[download]')
        : null;
      if (!anchor) return;
      var href = anchor.getAttribute('href') || '';
      if (href.indexOf('blob:') !== 0) return; // Blob以外は従来動作
      event.preventDefault();
      event.stopPropagation();
      var filename = anchor.getAttribute('download') || DEFAULT_FILENAME;
      fetch(href)
        .then(function (res) { return res.blob(); })
        .then(function (blob) { return saveBlobAsFile(filename, blob); })
        .catch(function (err) {
          showToast('保存に失敗しました: ' + (err && err.message ? err.message : err));
        });
    }, true); // capture: 既存ハンドラより先に受ける
  }

  /* ---------- 2. 外部URLはシステムブラウザへ（連携先は相手アプリへ） ---------- */
  var originalOpen = window.open;
  window.open = function (url) {
    if (typeof url === 'string') {
      var schemeUrl = rewriteToScheme(url);
      if (schemeUrl) {
        if (schemeUrl.indexOf(OWN_SCHEME + '://') === 0) {
          // 自分宛てなら画面遷移せず、その場で受け取る
          handleIncomingUrl(schemeUrl);
          return null;
        }
        // カスタムスキームへの遷移はCapacitorがIntentとして相手アプリを開く。
        // 相手が未インストールだと何も起きないため、画面が切り替わらなければ
        // Web版をシステムブラウザで開いてフォールバックする。
        var fallbackTimer = setTimeout(function () {
          document.removeEventListener('visibilitychange', cancelFallback);
          if (!document.hidden) {
            showToast('連携先アプリを開けなかったため、Web版を開きます。');
            if (Browser && typeof Browser.open === 'function') {
              Browser.open({ url: url }).catch(function () {
                if (originalOpen) originalOpen.call(window, url, '_blank');
              });
            } else if (originalOpen) {
              originalOpen.call(window, url, '_blank');
            }
          }
        }, 2500);
        function cancelFallback() {
          if (document.hidden) {
            clearTimeout(fallbackTimer);
            document.removeEventListener('visibilitychange', cancelFallback);
          }
        }
        document.addEventListener('visibilitychange', cancelFallback);
        window.location.href = schemeUrl;
        return null;
      }
      if (/^https?:\/\//i.test(url) && Browser && typeof Browser.open === 'function') {
        Browser.open({ url: url }).catch(function () {
          if (originalOpen) originalOpen.call(window, url, '_blank');
        });
        return null;
      }
    }
    return originalOpen ? originalOpen.apply(window, arguments) : null;
  };

  /* ---------- 3. share / clipboard をプラグインへ ---------- */
  if (Share && typeof Share.share === 'function') {
    try {
      Object.defineProperty(window.navigator, 'share', {
        configurable: true,
        value: function (data) {
          data = data || {};
          return Share.share({
            title: data.title,
            text: data.text,
            url: data.url,
          });
        },
      });
    } catch (e) { /* 既存フォールバック維持 */ }
  }
  if (Clipboard && typeof Clipboard.write === 'function' && window.navigator.clipboard) {
    try {
      Object.defineProperty(window.navigator.clipboard, 'writeText', {
        configurable: true,
        value: function (text) {
          return Clipboard.write({ string: String(text) });
        },
      });
    } catch (e) { /* 既存フォールバック維持 */ }
  }

  /* ---------- 4. カスタムスキームで送られた文章の受け取り ---------- */
  var lastIncomingUrl = '';
  var lastIncomingAt = 0;

  function applyReceivedText(text) {
    var attempts = 0;
    (function tryApply() {
      attempts++;
      var el = document.getElementById(INPUT_ID);
      // 起動直後は入力欄や既存スクリプトの準備が済んでいないことがある
      if ((!el || document.readyState === 'loading') && attempts < 50) {
        setTimeout(tryApply, 100);
        return;
      }
      if (!el) return;
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (STORAGE_KEY) {
        try { localStorage.setItem(STORAGE_KEY, text); } catch (e) { /* 自動保存はinputイベント側でも行われる */ }
      }
      
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToast('文章を受け取りました。');
    })();
  }

  function handleIncomingUrl(url) {
    if (!url || String(url).indexOf(OWN_SCHEME + '://') !== 0) return;
    var now = Date.now();
    // 起動直後は getLaunchUrl と appUrlOpen の両方が来ることがある
    if (url === lastIncomingUrl && now - lastIncomingAt < 3000) return;
    lastIncomingUrl = url;
    lastIncomingAt = now;
    var text = null;
    try {
      text = new URL(url).searchParams.get('text');
    } catch (e) { /* 読めないURLは無視 */ }
    if (text) applyReceivedText(text);
  }

  if (App) {
    if (typeof App.addListener === 'function') {
      App.addListener('appUrlOpen', function (event) {
        handleIncomingUrl(event && event.url);
      });
    }
    if (typeof App.getLaunchUrl === 'function') {
      App.getLaunchUrl().then(function (result) {
        if (result && result.url) handleIncomingUrl(result.url);
      }).catch(function () { /* 通常起動 */ });
    }
  }
})();
