/* 방문 기록을 우리 서버로 보낸다.

   opennegolab.com 에서만 보낸다 — 로컬이나 미리보기 주소에서 시험한 것이
   실제 숫자에 섞이면 통계를 믿을 수 없게 된다. (Google Analytics 도 같은 조건)

   sendBeacon 을 먼저 쓴다. 링크를 눌러 페이지를 떠나는 순간에도 요청이
   끊기지 않고 나간다. 없는 브라우저에서는 fetch 로 대신한다.

   기록이 실패해도 방문자에게는 아무 일도 일어나지 않아야 한다. 그래서
   전부 try 로 감싸고, 실패해도 조용히 넘어간다. */
(function () {
  var live = /(^|\.)opennegolab\.com$/i.test(location.hostname);

  /* 광고 표시(utm) — 광고 주소에 붙은 utm_* 를 같이 보낸다. 같은 방문 안에서 다른 페이지로
     옮겨 가도 남도록 이 탭(sessionStorage)에 기억한다. utm 없이 Meta 광고가 붙이는 fbclid 만
     있으면 source 를 "meta" 로만 적는다 (fbclid 값 자체는 보내지 않는다) */
  var utm = {};
  try {
    var q = new URLSearchParams(location.search), got = false;
    ["source", "medium", "campaign", "content"].forEach(function (k) {
      var v = q.get("utm_" + k);
      if (v) { utm[k] = v.slice(0, 80); got = true; }
    });
    if (!got && q.get("fbclid")) { utm = { source: "meta", medium: "(utm 없음)" }; got = true; }
    if (got) sessionStorage.setItem("onl.utm", JSON.stringify(utm));
    else utm = JSON.parse(sessionStorage.getItem("onl.utm") || "{}") || {};
  } catch (e) { utm = {}; }

  window.onlHit = function (kind) {
    if (!live) return;
    try {
      var body = JSON.stringify({
        kind: kind,
        path: location.pathname,
        ref: document.referrer || "",
        utm: utm
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/hit", new Blob([body], { type: "application/json" }));
      } else {
        fetch("/api/hit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          keepalive: true
        });
      }
    } catch (e) {}
  };

  window.onlHit("view");
})();
