/* global S2033 */
(function () {
  var $ = function (sel) { return document.querySelector(sel); };

  var nodes = [];
  var byId = {};
  var showRecommend = true;
  var selectedId = null;
  var returnResultId = null;
  var detailTrail = [];
  var trailLimit = 50;
  var pageSize = 50;
  var hits = [];
  var visibleCount = 0;

  function boot() {
    var err = $("#error");
    try {
      var seed = (window.S2033 && window.S2033.SEED) || null;
      if (!seed || !seed.nodes || !seed.nodes.length) {
        throw new Error("임베드 시드 없음 — scripts/sync-seed.ps1 실행");
      }
      nodes = seed.nodes;
      byId = {};
      for (var i = 0; i < nodes.length; i++) byId[nodes[i].id] = nodes[i];
      err.hidden = true;
      $("#search").addEventListener("input", renderList);
      $("#more").addEventListener("click", function () { appendResults(true); });
      $("#recommend").addEventListener("change", function (e) {
        showRecommend = e.target.checked;
        if (selectedId) renderDetail(selectedId);
      });
      renderList();
    } catch (e) {
      err.hidden = false;
      err.textContent = "시드 로드 실패: " + e.message;
      $("#list").innerHTML = "";
      $("#detail").innerHTML = "";
    }
  }

  function renderList() {
    if (detailTrail.length) {
      detailTrail = [];
      var back = $("#detail .back-scene");
      if (back) back.remove();
    }
    hits = S2033.searchNodes(nodes, $("#search").value);
    if (selectedId != null && !hits.some(function (node) { return String(node.id) === selectedId; })) {
      selectedId = null;
      returnResultId = null;
    }
    if (selectedId === null) {
      $("#detail").innerHTML = hits.length
        ? '<p class="empty">검색 결과에서 인카운터를 고르세요.</p>'
        : '<p class="empty">다른 단어로 검색해 보세요.</p>';
    }
    $("#list").textContent = "";
    visibleCount = 0;
    appendResults(false);
  }

  function syncSelection() {
    $("#list").querySelectorAll("button[data-id]").forEach(function (button) {
      var active = button.getAttribute("data-id") === String(selectedId);
      button.parentNode.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function makeResult(n) {
    var li = document.createElement("li");
    var button = document.createElement("button");
    button.type = "button";
    button.className = "result-button";
    button.setAttribute("data-id", n.id);
    button.innerHTML = "<strong>" + escapeHtml(n.title) + '</strong><span class="story">' +
      escapeHtml(n.story || "") + "</span>";
    button.addEventListener("click", function (event) {
      selectedId = event.currentTarget.getAttribute("data-id");
      detailTrail = [];
      returnResultId = selectedId;
      syncSelection();
      renderDetail(selectedId);
      focusDetail();
    });
    li.appendChild(button);
    return li;
  }

  function appendResults(moveFocus) {
    var ul = $("#list");
    var end = Math.min(hits.length, visibleCount + pageSize);
    var first = null;
    var pinned = ul.querySelector("[data-return-index]");
    if (pinned && Number(pinned.dataset.returnIndex) < end) {
      pinned.remove();
      pinned = null;
    }
    for (var i = visibleCount; i < end; i++) {
      var li = makeResult(hits[i]);
      ul.insertBefore(li, pinned);
      if (!first) first = li.querySelector("button");
    }
    visibleCount = end;
    syncSelection();
    updateResultCount();
    $("#more").hidden = visibleCount >= hits.length;
    if (moveFocus && first) first.focus();
  }

  function updateResultCount() {
    var count = visibleCount + ($("#list [data-return-index]") ? 1 : 0);
    $("#result-count").textContent = hits.length
      ? "검색 결과 " + hits.length + "건 · " + count + "건 표시"
      : "검색 결과 없음";
  }

  function focusDetail() {
    var pane = $("#detail");
    var title = pane.querySelector("h2");
    if (!title) return;
    pane.scrollTop = 0;
    title.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 720px)").matches) pane.scrollIntoView({ block: "start" });
  }

  function focusResults() {
    var target = hits.findIndex(function (node) { return String(node.id) === returnResultId; });
    if (target < 0) {
      target = hits.findIndex(function (node) { return String(node.id) === selectedId; });
    }
    // A broader filter may keep this detail but move it beyond page one.
    if (target >= visibleCount) {
      var list = $("#list");
      var pinned = list.querySelector("[data-return-index]");
      if (!pinned || Number(pinned.dataset.returnIndex) !== target) {
        if (pinned) pinned.remove();
        pinned = makeResult(hits[target]);
        pinned.dataset.returnIndex = target;
        list.appendChild(pinned);
        syncSelection();
        updateResultCount();
      }
    }
    var buttons = $("#list").querySelectorAll("button[data-id]");
    var targetId = target >= 0 ? String(hits[target].id) : null;
    var original = Array.prototype.find.call(buttons, function (button) {
      return button.getAttribute("data-id") === targetId;
    });
    (original || $("#search")).focus();
  }

  function focusPreviousScene() {
    var prior = detailTrail.pop();
    if (!prior) return;
    selectedId = prior.id;
    syncSelection();
    renderDetail(selectedId);
    var origin = $("#detail").querySelectorAll("a.next")[prior.link];
    if (origin) origin.focus();
    else focusDetail();
  }

  function renderDetail(id) {
    var node = byId[id];
    var pane = $("#detail");
    if (!node) {
      pane.innerHTML = '<p class="empty">노드를 찾을 수 없습니다</p>';
      return;
    }
    var choices = (node.choices || [])
      .map(function (c) {
        var rec = showRecommend && c.recommend ? " recommend" : "";
        var effectsHtml = (c.effects || [])
          .map(function (e) {
            if (e && e.type === "chance") {
              var pct = Math.round((e.successRate || 0) * 100);
              var ok = S2033.formatAll(e.success) || "-";
              var bad = S2033.formatAll(e.failure) || "-";
              return (
                '<div class="effects">' +
                '<span class="tone-chance">' + pct + "%</span> " +
                '<span class="tone-good">성공: ' + escapeHtml(ok) + "</span>" +
                " / " +
                '<span class="tone-bad">실패: ' + escapeHtml(bad) + "</span>" +
                "</div>"
              );
            }
            var tone = S2033.tone(e);
            return (
              '<div class="effects">' +
              '<span class="effect-pill tone-' + tone + '">' +
              escapeHtml(S2033.format(e)) +
              "</span></div>"
            );
          })
          .join("");
        var next = "";
        if (c.nextId && byId[c.nextId]) {
          next =
            '<a class="next" href="#" data-next="' +
            escapeAttr(c.nextId) +
            '">다음: ' +
            escapeHtml(byId[c.nextId].title) +
            " →</a>";
        }
        return (
          '<div class="choice' +
          rec +
          '"><div class="text">' +
          escapeHtml(c.text) +
          "</div>" +
          (effectsHtml || "") +
          next +
          "</div>"
        );
      })
      .join("");

    pane.innerHTML =
      '<p class="muted">' +
      escapeHtml(node.story || "") +
      '</p><h2 tabindex="-1">' +
      escapeHtml(node.title) +
      '</h2><div class="detail-actions">' +
      (detailTrail.length ? '<button type="button" class="back-scene">이전 장면</button>' : '') +
      '<button type="button" class="back-results">검색 결과로 돌아가기</button></div>' +
      (node.body ? renderBody(node.body) : "") +
      (choices || '<p class="empty">선택지 없음</p>');

    pane.querySelector(".back-results").addEventListener("click", focusResults);
    var previous = pane.querySelector(".back-scene");
    if (previous) previous.addEventListener("click", focusPreviousScene);
    pane.querySelectorAll("a.next").forEach(function (a, index) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        var nextId = a.getAttribute("data-next");
        if (!nextId || nextId === selectedId || !byId[nextId]) return;
        detailTrail.push({ id: selectedId, link: index });
        if (detailTrail.length > trailLimit) detailTrail.shift();
        selectedId = nextId;
        syncSelection();
        renderDetail(selectedId);
        focusDetail();
      });
    });
  }

  function renderBody(text) {
    var p = "<p>" + escapeHtml(text) + "</p>";
    return text.length > 120 ? '<details class="body"><summary>장면 설명</summary>' + p + "</details>" : p;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
