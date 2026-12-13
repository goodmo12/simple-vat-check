/* 간이과세 배제 확인 — 순수 바닐라 JS. 빌드 도구/외부 라이브러리 없음.
 * 데이터는 fetch()가 아니라 <script> 임베드(window.TF_META / TF_JONGMOK / TF_JIYEOK)로 로드한다.
 * 이유: file:// 로 직접 열었을 때 브라우저가 fetch()의 로컬 파일 CORS를 막는 경우가 있어,
 * "브라우저에서 직접 열어도 그대로 동작해야 한다"는 요구를 만족시키기 위함.
 * 원본 data/*.json 파일은 건드리지 않고, 같은 내용을 감싼 data/*.data.js 파일을 별도로 둔다.
 */

(function () {
  "use strict";

  // 방문 측정(visit-count.js). 없거나 막혀도 도구는 그대로 동작한다. 입력값은 보내지 않는다.
  var TFA = window.TF_VISIT || { trackPageview: function () {}, trackEvent: function () {}, EVENTS: {} };
  TFA.trackPageview();
  var trackUse = TFA.makeUseTracker ? TFA.makeUseTracker() : function () {};

  // ---------- 0. 데이터 로드 확인 ----------
  // 자료 파일 하나가 안 와도, 불러온 자료만으로 되는 탭은 동작한다. 안 되는 탭에는 쉬운 말 안내를 보이고 그 탭의 입력칸은 숨긴다.
  //   ① 업종 탭 = 고시 정보(META: 시 목록) + 업종 자료(JONGMOK)   ② 위치 탭 = 지역 자료(JIYEOK)
  var tier1Ready = !!(window.TF_META && window.TF_JONGMOK);
  var tier2Ready = !!window.TF_JIYEOK;
  var META = window.TF_META || {};
  var JONGMOK = window.TF_JONGMOK || [];
  var JIYEOK = window.TF_JIYEOK || [];

  if (!tier1Ready || !tier2Ready) {
    var errBanner = document.getElementById("dataError");
    if (errBanner) errBanner.hidden = false;
  }

  // ---------- 유틸 ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function el(html) {
    var wrap = document.createElement("div");
    wrap.innerHTML = html.trim();
    return wrap.firstElementChild;
  }

  // search_key와 동일한 규칙으로 사용자 입력을 정규화한다 (데이터 측 정규화 규칙과 반드시 일치해야 함).
  // 1) '㈜' 제거 2) NFKC 정규화 3) '(주)' 리터럴 제거 4) 괄호류 제거 5) 중점/구분자 제거 6) 공백 전부 제거 7) 소문자화
  function normQuery(s) {
    s = String(s == null ? "" : s);
    s = s.replace(/㈜/g, "");
    s = s.normalize("NFKC");
    s = s.replace(/\(주\)/g, "");
    s = s.replace(/[()\[\]]/g, "");
    s = s.replace(/[·․‧ㆍ・]/g, "");
    s = s.replace(/\s+/g, "");
    s = s.toLowerCase();
    return s;
  }

  // 표시용 한글 자간 공백 정리: "한글 1글자 + 공백 + 한글 1글자" 패턴이 연속될 때만 공백을 제거한다.
  // (예: "백 화 점" → "백화점"). 의미 있는 띄어쓰기(다글자 토큰 사이 공백)는 건드리지 않는다.
  // 확신이 안 서는 패턴은 원문 그대로 둔다(보수적 처리).
  function fixSpacedHangul(s) {
    if (!s) return s;
    var tokens = s.split(" ");
    var isSingleHangul = function (t) { return t.length === 1 && /[가-힣]/.test(t); };
    var out = [];
    var i = 0;
    while (i < tokens.length) {
      if (isSingleHangul(tokens[i])) {
        var j = i;
        var buf = "";
        while (j < tokens.length && isSingleHangul(tokens[j])) {
          buf += tokens[j];
          j++;
        }
        if (j - i >= 2) {
          out.push(buf);
        } else {
          out.push(tokens[i]);
        }
        i = j;
      } else {
        out.push(tokens[i]);
        i++;
      }
    }
    return out.join(" ");
  }

  // ---------- 1. 공통 정보 채우기 ----------
  var metaOk = !!window.TF_META;
  document.getElementById("noticeLine").textContent = metaOk
    ? (META.notice_no || "고시번호 미상") + " · 시행일 " + (META.effective_date || "미상")
    : "고시 정보를 불러오지 못했습니다";

  document.getElementById("sourceLine").textContent = metaOk
    ? "출처: " + (META.notice_no || "") + " (시행일 " + (META.effective_date || "") + "). " +
      "이 페이지는 고시 원문을 요약·정리한 참고 자료이며 법적 효력은 원문 고시에 있습니다."
    : "이 페이지는 고시 원문을 요약·정리한 참고 자료이며 법적 효력은 원문 고시에 있습니다.";

  var art7 = document.getElementById("article7Text");
  if (art7) art7.textContent = (META.articles && META.articles["제7조"]) || "원문을 불러오지 못했습니다. 페이지를 새로고침해 주세요.";

  var art6 = document.getElementById("article6Text");
  if (art6) art6.textContent = (META.articles && META.articles["제6조"]) || "원문을 불러오지 못했습니다. 페이지를 새로고침해 주세요.";

  var excList = document.getElementById("exceptionList");
  if (excList && Array.isArray(META.jiyeok_exceptions)) {
    META.jiyeok_exceptions.forEach(function (ex) {
      var li = document.createElement("li");
      li.textContent = ex;
      excList.appendChild(li);
    });
  } else if (excList) {
    var liNo = document.createElement("li");
    liNo.textContent = "예외 내용을 불러오지 못했습니다. 페이지를 새로고침해 주세요.";
    excList.appendChild(liNo);
  }

  // 결과가 시작되는 곳으로 화면을 옮기고 초점을 둔다(휴대폰에서는 결과가 첫 화면 아래라 검색해도 아무 일 없는 듯 보임).
  // keepFocus(+anchor): 키보드로 목록을 훑는 중 — 초점은 두던 곳(anchor)에 두고, 화면은 결과 제목이 보일 만큼만 옮긴다.
  //   anchor(세무서 목록)가 화면 밖으로 나가지 않는 범위에서만 스크롤한다(결과가 목록 바로 아래라 대개 옮길 필요도 없음).
  // 안드로이드 크롬(108+)은 키보드가 닫힐 때 보이는 창을 다시 맞추며 스크롤을 되돌린다(키보드는 visualViewport만 줄임).
  //   ※ 추정 — 실기기 재현 안 됨, 지휘자 폰에서 첫 누름 실패 관찰(12-13). 헤드리스 시험은 흉내(tests/e2e-keyboard.mjs)로만 본다.
  // 그래서 키보드가 열려 있던 검색은 입력칸 초점을 풀고, 창이 키보드 없는 크기로 돌아와 잠잠해진 뒤에 옮긴다.
  //   키보드가 없던 검색은 바로 옮기고, 잠시 뒤 한 번 더 확인한다(그 사이 되돌려졌으면 다시 옮김).
  var KB_OPEN_MIN_PX = 120;      // 보이는 창(확대 보정)이 이만큼 이상 줄었으면 키보드가 열린 것(주소창 변화는 이보다 훨씬 작고 휴대폰 키보드는 보통 250px 이상 — 추정, 실기기 값 아님)
  var KB_QUIET_MS = 120;         // 닫힘 크기가 된 뒤 resize가 이만큼 잠잠하면 끝난 것으로 본다(닫히는 동안 resize가 여러 번 오고, 스크롤 되돌림이 resize 뒤에 올 수 있음 — 추정)
  var KB_WAIT_MAX_MS = 1000;     // 느린 키보드 대비 상한 — 여기까지 가는 것은 닫힘 신호가 안 오는 오판일 때뿐이다
  var KB_RECHECK_MS = 300;       // 키보드가 없던 검색을 바로 옮긴 뒤 다시 확인하는 시점
  var USER_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"]; // 기다리는 동안 사용자가 직접 손댔다는 신호(브라우저의 스크롤 되돌림은 이 이벤트를 내지 않음)
  var scrollSeq = 0;             // 마지막 showResult 호출만 유효하게 하는 번호(연달아 검색해도 앞 대기가 뒤 결과를 망치지 않게)
  function kbIsOpen(vv) { return window.innerHeight - vv.height * vv.scale > KB_OPEN_MIN_PX; } // vv.scale: 핀치 확대로 줄어든 높이를 키보드로 오판하지 않게
  function showResult(out, keepFocus, anchor) {
    var first = out.firstElementChild;
    if (!first) return;
    var seq = ++scrollSeq;
    first.setAttribute("tabindex", "-1");
    var vv = window.visualViewport;
    if (!keepFocus && vv) {
      var wasOpen = kbIsOpen(vv), quiet = 0, cap = 0, done = false, touched = false;
      var onUser = function () { touched = true; }; // 검색을 누른 그 탭은 이미 지나갔다(결과를 그린 뒤 여기서 붙임)
      var finish = function () {
        if (done) return; done = true;
        vv.removeEventListener("resize", onResize); clearTimeout(quiet); clearTimeout(cap);
        USER_EVENTS.forEach(function (n) { window.removeEventListener(n, onUser, true); });
        if (!touched && seq === scrollSeq) requestAnimationFrame(function () { if (seq === scrollSeq) scrollToResult(first); }); // 사용자가 손댔으면 화면·초점을 뺏지 않는다
      };
      USER_EVENTS.forEach(function (n) { window.addEventListener(n, onUser, { capture: true, passive: true }); });
      var onResize = function () { clearTimeout(quiet); if (!kbIsOpen(vv)) quiet = setTimeout(finish, KB_QUIET_MS); };
      if (wasOpen) {
        var ae = document.activeElement;
        if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) ae.blur();
      } else {
        scrollToResult(first);
        quiet = setTimeout(finish, KB_RECHECK_MS);
      }
      vv.addEventListener("resize", onResize);
      cap = setTimeout(finish, KB_WAIT_MAX_MS);
      return;
    }
    var top = first.getBoundingClientRect().top;
    if (keepFocus) {
      if (top >= 0 && top < window.innerHeight - 60) return; // 이미 보임
      var delta = top - 8;
      if (anchor) delta = Math.min(delta, anchor.getBoundingClientRect().top - 8);
      if (delta > 0) window.scrollBy(0, delta);
      return;
    }
    scrollToResult(first);
  }
  function scrollToResult(first) {
    var top = first.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.4) first.scrollIntoView({ block: "start" });
    try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); }
  }

  // ---------- 2. 탭 전환 ----------
  var tabBtns = document.querySelectorAll(".tab-btn");
  tabBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      tabBtns.forEach(function (b) { b.classList.remove("active"); });
      document.querySelectorAll(".tab-panel").forEach(function (p) { p.classList.remove("active"); });
      btn.classList.add("active");
      document.getElementById(btn.dataset.tab).classList.add("active");
    });
  });

  // 자료가 안 온 탭 안내(입력칸을 숨기고 쉬운 말로). 되는 탭이 있으면 처음 화면은 그 탭으로.
  function markUnavailable(noticeId, hideId, otherReady, otherName, what) {
    var n = document.getElementById(noticeId);
    n.textContent = "이 탭에 필요한 " + what + " 자료를 불러오지 못해 지금은 쓸 수 없습니다. 페이지를 새로고침해 주세요." +
      (otherReady ? " " + otherName + "번 탭은 그대로 쓰실 수 있습니다." : "");
    n.hidden = false;
    document.getElementById(hideId).hidden = true;
  }
  if (!tier1Ready) markUnavailable("tier1Unavailable", "tier1Form", tier2Ready, "②", "업종");
  if (!tier2Ready) markUnavailable("tier2Unavailable", "tier2Controls", tier1Ready, "①", "지역");
  if (!tier1Ready && tier2Ready) document.querySelector('[data-tab="tier2"]').click();

  // ===================================================================
  // TIER 1 — 종목기준
  // ===================================================================

  var CAPITAL_CITIES = (META.jongmok_regions && META.jongmok_regions.cities) || [];

  var capitalCitySelect = document.getElementById("capitalCitySelect");
  var capitalCityPlaceholder = document.createElement("option");
  capitalCityPlaceholder.value = "";
  capitalCityPlaceholder.textContent = "시를 선택하십시오";
  capitalCitySelect.appendChild(capitalCityPlaceholder);
  CAPITAL_CITIES.forEach(function (city) {
    var opt = document.createElement("option");
    opt.value = city;
    opt.textContent = city;
    capitalCitySelect.appendChild(opt);
  });

  var regionSelect = document.getElementById("regionSelect");
  var capitalCityWrap = document.getElementById("capitalCityWrap");
  var eupmyeonWrap = document.getElementById("eupmyeonWrap");
  var eupmyeonCheck = document.getElementById("eupmyeonCheck");

  // 지역·시·읍면 칸을 바꾸면, 이미 검색한 결과는 새 지역으로 다시 판정한다(옛 결과를 새 지역 것으로 오해하지 않게).
  var lastTier1Query = null; // 마지막으로 검색한 말. null 이면 아직 검색 전
  function rejudgeTier1() {
    if (lastTier1Query === null) return;
    // 지금 칸에 적힌 검색어로 다시 판정한다(칸을 고쳐 놓고 지역만 바꿔도 옛 검색어로 판정하지 않게). 빈칸이면 결과를 비운다.
    var cur = document.getElementById("jongmokQuery").value;
    if (!cur.trim()) { document.getElementById("tier1Result").innerHTML = ""; lastTier1Query = null; return; }
    renderTier1(cur, false);
  }
  regionSelect.addEventListener("change", function () {
    var v = regionSelect.value;
    capitalCityWrap.hidden = v !== "capital17";
    eupmyeonWrap.hidden = (v !== "capital17" && v !== "gwangyeoksi");
    rejudgeTier1();
  });
  capitalCitySelect.addEventListener("change", rejudgeTier1);
  eupmyeonCheck.addEventListener("change", rejudgeTier1);

  // 종목기준 적용 지역 판정: 서울특별시 / 광역시(읍·면 제외) / 수도권 17개 시(읍·면 제외)
  function jongmokRegionQualifies() {
    var v = regionSelect.value;
    if (!v) return null; // 미선택
    if (v === "seoul") return true;
    if (v === "gwangyeoksi") return !eupmyeonCheck.checked;
    if (v === "capital17") {
      if (!capitalCitySelect.value) return null; // 시 미선택
      return !eupmyeonCheck.checked;
    }
    return false; // other
  }

  function searchJongmok(query) {
    var q = query.trim();
    if (/^\d{6}$/.test(q)) {
      return JONGMOK.filter(function (row) { return row.code === q; });
    }
    var nq = normQuery(q);
    return JONGMOK.filter(function (row) {
      return (row.search_key || "").indexOf(nq) !== -1;
    });
  }

  document.getElementById("tier1Form").addEventListener("submit", function (e) {
    e.preventDefault();
    renderTier1(document.getElementById("jongmokQuery").value, true);
    showResult(document.getElementById("tier1Result"));
  });

  // fromUser: 검색 단추로 새로 검색(true) / 지역을 바꿔 다시 판정(false — 사용 횟수에 안 세고 화면도 안 옮김)
  function renderTier1(query, fromUser) {
    var out = document.getElementById("tier1Result");
    out.innerHTML = "";
    lastTier1Query = query;

    if (!query || !query.trim()) {
      out.appendChild(el('<div class="result-msg error">검색어를 입력해 주세요.</div>'));
      return;
    }

    // 정규화 이전(raw) 값만 검사하는 위 가드는 "(", "·", "()" 같은 구두점만 입력한
    // 경우를 못 잡는다 - normQuery()가 이런 입력을 빈 문자열로 만들고
    // search_key.indexOf("")===0 이라 전건이 매칭돼 버린다(실측: 배제업종 127건
    // 전체 매칭). 6자리 코드 입력은 정규화를 거치지 않고 별도 경로로 처리되므로
    // 이 가드에서 제외한다.
    var trimmedJongmokQuery = query.trim();
    if (!/^\d{6}$/.test(trimmedJongmokQuery) && !normQuery(trimmedJongmokQuery)) {
      out.appendChild(el('<div class="result-msg error">검색어를 입력해 주세요. (문장부호만으로는 검색할 수 없습니다)</div>'));
      return;
    }

    if (fromUser) trackUse(TFA.EVENTS.searchJongmok);
    var matches = searchJongmok(query);
    var regionQ = jongmokRegionQualifies(); // true / false / null

    if (matches.length === 0) {
      out.appendChild(el(
        '<div class="result-msg">' +
        '"' + esc(query.trim()) + '" 은(는) <strong>배제업종 목록(127건)</strong>에서 찾을 수 없습니다.<br>' +
        '이는 "그런 업종이 없다"는 뜻이 아니라 <strong>이 목록에 없다</strong>는 뜻입니다. ' +
        '정확한 업종·업태·코드는 <a href="https://hometax.go.kr" target="_blank" rel="noopener">홈택스 업종코드 조회</a>에서 확인하십시오.<br>' +
        '법령(부가가치세법 시행령)으로 따로 간이과세에서 배제되는 업종은 이 도구가 확인하지 않습니다. 이 목록에 없더라도 간이과세가 가능하다는 뜻이 아니니, 관할 세무서에 확인하십시오.<br>' +
        "혹시 건물명·지역명을 찾으시나요? ②번 탭에서 검색하십시오." +
        "</div>"
      ));
      return;
    }

    // 전체 판정 배너
    // 검색이 search_key 부분문자열 매칭이라, 짧은 검색어(예: 한 글자)는 우연히 여러 업종에
    // 매칭될 수 있다. 매칭이 2건 이상인 상태에서 확정형 배너("배제 대상에 해당할 수 있습니다")를
    // 띄우면, 사용자가 자기 업종을 특정하지도 않은 채 "나는 배제 대상"이라고 오독할 위험이 있다
    // (위험쪽 오도). 그래서 매칭이 정확히 1건일 때만 확정형을 쓰고, 2건 이상이면 "목록에서
    // 본인 업종을 먼저 확인하라"는 보류형(verdict-pending)으로 낮춘다 — 지역 판정 자체는
    // 그대로 보여주되 확정 문구만 조건부로 바꾼다.
    var matchCount = matches.length;
    var manyHint = matchCount > 20
      ? " 검색어가 짧아 결과가 많습니다. 업종명을 더 구체적으로 입력해 보십시오."
      : "";
    var verdictHtml;
    if (regionQ === null) {
      verdictHtml = '<div class="verdict verdict-pending">지역을 선택하지 않아 최종 판정을 보류합니다. 아래는 종목 매칭 결과만 보여드립니다.</div>';
    } else if (matchCount >= 2) {
      if (regionQ === true) {
        verdictHtml =
          '<div class="verdict verdict-pending">검색 결과가 ' + matchCount + '건입니다. ' +
          '<strong>귀하의 업종이 아래 목록에 있는지 먼저 확인하십시오.</strong> 해당하는 업종이 있다면, ' +
          "선택하신 지역이 종목기준 적용 지역에 해당하여 종목기준 배제 대상일 수 있습니다." + manyHint + "</div>";
      } else {
        verdictHtml =
          '<div class="verdict verdict-pending">검색 결과가 ' + matchCount + '건입니다. ' +
          '<strong>귀하의 업종이 아래 목록에 있는지 먼저 확인하십시오.</strong> 선택하신 지역은 종목기준 적용 지역' +
          "(서울특별시 / 광역시 읍·면 제외 / 수도권 17개 시 읍·면 제외)에 해당하지 않아, " +
          "해당하는 업종이 있더라도 종목기준으로는 배제되지 않습니다." + manyHint + "</div>";
      }
    } else if (regionQ === true) {
      verdictHtml =
        '<div class="verdict verdict-excluded">매칭된 업종이 배제업종 목록에 있고, 선택하신 지역이 종목기준 적용 지역에 해당하여 ' +
        '<strong>종목기준 배제 대상에 해당할 수 있습니다.</strong></div>';
    } else {
      verdictHtml =
        '<div class="verdict verdict-not-excluded">매칭된 업종이 배제업종 목록에는 있으나, 선택하신 지역은 종목기준 적용 지역' +
        '(서울특별시 / 광역시 읍·면 제외 / 수도권 17개 시 읍·면 제외)에 해당하지 않아 ' +
        '<strong>종목기준으로는 배제되지 않습니다.</strong></div>';
    }
    // 코드처럼 숫자와 공백뿐이면 공백을 뺀 꼴로 보인다(「552 107」과 「552107」은 같은 검색)
    var shownQuery = /^[\d\s]+$/.test(query) ? query.replace(/\s+/g, "") : query.trim();
    out.appendChild(el('<h3 class="result-title">"' + esc(shownQuery) + '" 검색 결과 ' + matchCount + "건</h3>"));
    out.appendChild(el(verdictHtml));

    var list = document.createElement("div");
    matches.forEach(function (row) {
      list.appendChild(el(
        '<div class="card"><h3>' + esc(row["업태"]) + " · " + esc(fixSpacedHangul(row["종목"])) + '</h3>' +
        '<div class="code">업종코드: ' + esc(row.code) + "</div></div>"
      ));
    });
    out.appendChild(list);

    out.appendChild(el(
      '<p class="caution">※ 이 결과는 종목기준(제4조) 단독 판정입니다. 아래 지역기준 검색 결과와 합쳐서 ' +
      "하나의 최종 결론으로 보지 마십시오 — 제6조 적용순위 해석이 확정되어 있지 않습니다. " +
      '자세한 내용은 하단 "제6조" 안내를 참고하십시오.</p>'
    ));
  }

  // ===================================================================
  // TIER 2 — 지역기준
  // ===================================================================

  var myCodeInput = document.getElementById("myCodeInput");
  var lastTier2Rows = null; // 마지막 검색 결과 — 업종코드 입력 변경 시 재렌더용

  // 모드 전환 (건물명 검색 / 세무서 드릴다운)
  var modeBtns = document.querySelectorAll(".mode-btn");
  var nameForm = document.getElementById("tier2NameForm");
  var officeForm = document.getElementById("tier2OfficeForm");
  modeBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      modeBtns.forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      var isName = btn.dataset.mode === "name";
      nameForm.hidden = !isName;
      officeForm.hidden = isName;
      document.getElementById("tier2Result").innerHTML = "";
      lastTier2Rows = null;
    });
  });

  // 지방국세청 옵션 채우기 (등장 순서 유지, 중복 제거)
  var regionalOfficeSelect = document.getElementById("regionalOfficeSelect");
  var seenOffices = [];
  JIYEOK.forEach(function (row) {
    if (row.regional_office && seenOffices.indexOf(row.regional_office) === -1) {
      seenOffices.push(row.regional_office);
    }
  });
  seenOffices.forEach(function (office) {
    var opt = document.createElement("option");
    opt.value = office;
    opt.textContent = office;
    regionalOfficeSelect.appendChild(opt);
  });

  var taxOfficeSelect = document.getElementById("taxOfficeSelect");

  regionalOfficeSelect.addEventListener("change", function () {
    var office = regionalOfficeSelect.value;
    taxOfficeSelect.innerHTML = "";
    if (!office) {
      taxOfficeSelect.disabled = true;
      taxOfficeSelect.appendChild(el('<option value="">지방국세청을 먼저 선택하십시오</option>'));
      document.getElementById("tier2Result").innerHTML = ""; lastTier2Rows = null;
      return;
    }
    taxOfficeSelect.disabled = false;
    taxOfficeSelect.appendChild(el('<option value="">세무서를 선택하십시오</option>'));
    var seenTax = [];
    JIYEOK.forEach(function (row) {
      if (row.regional_office === office && row.tax_office && seenTax.indexOf(row.tax_office) === -1) {
        seenTax.push(row.tax_office);
      }
    });
    seenTax.forEach(function (tax) {
      var opt = document.createElement("option");
      opt.value = tax;
      opt.textContent = tax;
      taxOfficeSelect.appendChild(opt);
    });
    document.getElementById("tier2Result").innerHTML = ""; lastTier2Rows = null; // 지방청이 바뀌면 옛 결과 목록도 비운다(그 뒤 업종코드를 쳐도 옛 결과가 되살아나지 않게)
  });

  taxOfficeSelect.addEventListener("change", function () {
    var office = regionalOfficeSelect.value;
    var tax = taxOfficeSelect.value;
    if (!office || !tax) {
      document.getElementById("tier2Result").innerHTML = "";
      lastTier2Rows = null;
      return;
    }
    trackUse(TFA.EVENTS.pickOffice);
    var rows = JIYEOK.filter(function (r) { return r.regional_office === office && r.tax_office === tax; });
    renderTier2Rows(rows, { office: true, emptyMsg: "해당 세무서의 지역기준 데이터가 없습니다." });
    showResult(document.getElementById("tier2Result"), true, taxOfficeSelect); // 세무서 목록은 화살표로 훑을 수 있게 초점은 목록에 둔다
  });

  document.getElementById("tier2NameForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var query = document.getElementById("nameQuery").value;
    var out = document.getElementById("tier2Result");
    if (!query || !query.trim()) {
      out.innerHTML = "";
      out.appendChild(el('<div class="result-msg error">검색어를 입력해 주세요.</div>'));
      lastTier2Rows = null;
      showResult(out);
      return;
    }
    var nq = normQuery(query);
    if (!nq) {
      // 구두점만 입력한 경우(normQuery가 빈 문자열을 반환) indexOf("")===0 으로
      // 전건이 매칭되는 것을 막는다(실측: 지역기준 647건 전체 매칭).
      out.innerHTML = "";
      out.appendChild(el('<div class="result-msg error">검색어를 입력해 주세요. (문장부호만으로는 검색할 수 없습니다)</div>'));
      lastTier2Rows = null;
      showResult(out);
      return;
    }
    trackUse(TFA.EVENTS.searchName);
    var rows = JIYEOK.filter(function (row) {
      return (row.search_key || "").indexOf(nq) !== -1;
    });
    renderTier2Rows(rows, {
      emptyMsg:
        '"' + esc(query.trim()) + '" 이(가) 포함된 건물명·지역명을 고시 별표 4 지역기준 목록에서 찾을 수 없습니다. ' +
        "다른 표기(예: 동 이름, 상가명 축약형)로 다시 검색해 보십시오.<br>" +
        "혹시 업종을 찾으시나요? ①번 탭에서 검색하십시오."
    });
    showResult(out);
  });

  myCodeInput.addEventListener("input", function () {
    if (lastTier2Rows) renderTier2Rows(lastTier2Rows, { keepStored: true });
  });

  function myCode() {
    var v = myCodeInput.value.trim();
    return /^\d{6}$/.test(v) ? v : null;
  }

  // 업종 코드 말고 원문 글만으로 갈리는 행(scope_code_polarity=unknown)의 결론 종류.
  // all/area = 지휘자 결정 문구가 나오는 행(표지 있음), manual = 업종 조건을 못 읽은 행, empty = 적용범위 빈 행, code = 업종코드로 갈리는 행.
  function judgeKind(row) {
    if (row.scope_code_polarity !== "unknown") return { kind: "code" };
    var quoted = String(row.scope_raw || "").replace(/^[\s◦○․·‧∙•ㆍ-]+/, "").replace(/^[oO]\s+/, "").replace(/\s+/g, " ").trim();
    var areaM = row.scope_all_area ? /^(\d+(?:\.\d+)?)㎡(이상|초과|미만|이하)$/.exec(row.scope_all_area) : null;
    if (row.scope_all === "all") return { kind: "all", quoted: quoted, areaM: areaM };
    if (row.scope_all === "all_if_area" && areaM) return { kind: "area", quoted: quoted, areaM: areaM };
    if (!quoted) return { kind: "empty", quoted: quoted, areaM: areaM };
    return { kind: "manual", quoted: quoted, areaM: areaM };
  }
  // 한 행의 결론 분류와 업종코드 대조를 한 곳에서 낸다. 요약 줄과 카드 결론이 모두 이 함수 결과를 쓴다(따로 계산하면 어긋남).
  //   kind: all/area/manual/empty(위 judgeKind) · partial(코드 목록이 원문 대상의 일부뿐 — 목록 밖 업종도 배제일 수 있음) · code
  //   hit: 입력한 업종코드가 배제 대상 쪽 목록·범위에 걸림 / exHit: 제외(빠지는) 목록·범위에 걸림 — 둘 다 접지 않고 맨 앞에 둔다(hit 먼저).
  var RANGE_RE = /^(\d{6})\s*[∼～〜~-]\s*(\d{6})$/;
  function rowInfo(row, code) {
    var jk = judgeKind(row);
    var info = { jk: jk, kind: jk.kind, isExclude: row.scope_code_polarity === "exclude", codeList: null, exactHit: false, rangeHits: [], hit: false, exHit: false, outHit: false };
    if (row.scope_code_polarity === "unknown") return info;
    info.codeList = info.isExclude ? row.excluded_codes : row.included_codes;
    // 범위 표기(예: "552101∼552104")는 개별 코드로 전개하지 않고, 입력 코드가 그 범위 안에 드는지만 참고용으로 본다.
    // 앞뒤가 6자리 숫자가 아닌 변칙 표기(예: "552～")는 대조 대상에서 제외한다 — 억지로 해석하지 않는다.
    info.exactHit = !!(code && info.codeList && info.codeList.indexOf(code) !== -1);
    if (code && !info.exactHit) {
      var codeNum = parseInt(code, 10);
      (row.code_ranges || []).forEach(function (raw) {
        var m = RANGE_RE.exec(raw);
        if (m && codeNum >= parseInt(m[1], 10) && codeNum <= parseInt(m[2], 10)) info.rangeHits.push({ raw: raw });
      });
    }
    if (row.codes_partial && !info.isExclude) info.kind = "partial";
    // 걸린 곳 = 배제 대상 쪽만(include 목록 일치·include 범위 안). exHit = 제외(빠지는) 목록 일치·제외 범위 안 — 따로 센다.
    info.hit = !!code && !info.isExclude && (info.exactHit || info.rangeHits.length > 0);
    info.exHit = !!code && info.isExclude && (info.exactHit || info.rangeHits.length > 0);
    // outHit = 제외 목록 행인데 입력 코드가 목록에도 범위에도 없음 — 카드가 「원문에 귀하의 업종이 들어가면 배제 대상일 수 있다」고 말하는 곳.
    info.outHit = !!code && info.isExclude && !info.exactHit && info.rangeHits.length === 0;
    // partialOut = 목록이 불완전한 행인데 입력 코드가 목록에 없음 — 카드가 「목록에 없어도 원문 업종 전체가 배제 대상일 수 있다」고 말하는 곳.
    info.partialOut = !!code && info.kind === "partial" && !info.hit;
    return info;
  }
  var KIND_LABEL = {
    all: "업종과 상관없이 배제 대상일 수 있음",
    area: "업종과 상관없이 배제 대상일 수 있음",
    partial: "목록 밖 업종도 배제일 수 있음",
    manual: "업종 조건을 직접 확인해야 함",
    empty: "적용범위가 비어 있어 세무서 확인 필요",
    code: "업종코드에 따라 달라짐"
  };
  var KIND_ORDER = ["all", "area", "partial", "manual", "empty", "code"];
  var FIRST_SHOWN = 5; // 결과가 길면 처음 이만큼만 펼친다
  var tier2ShowAll = false;
  var tier2FromOffice = false; // 마지막 결과가 세무서로 찾기에서 온 것인지(안내 문구가 다름)
  var MANY_RESULTS = 20;

  function renderTier2Rows(rows, opts) {
    opts = opts || {};
    if (!opts.keepStored) { lastTier2Rows = rows; tier2ShowAll = false; tier2FromOffice = !!opts.office; }
    var out = document.getElementById("tier2Result");
    out.innerHTML = "";

    if (!rows || rows.length === 0) {
      out.appendChild(el('<div class="result-msg">' + (opts.emptyMsg || "검색 결과가 없습니다.") + "</div>"));
      return;
    }

    // 맨 위 요약 줄: 몇 건인지, 결론이 갈리는 종류별 건수
    var code = myCode();
    var infos = rows.map(function (r) { return rowInfo(r, code); });
    var hitCount = infos.filter(function (x) { return x.hit; }).length;
    var exHitCount = infos.filter(function (x) { return x.exHit; }).length;
    var outHitCount = infos.filter(function (x) { return x.outHit; }).length;
    var partialOutCount = infos.filter(function (x) { return x.partialOut; }).length;
    var exCondCount = 0; // 제외 목록에 있는 곳 가운데 면적·월세 조건이 붙은 곳(이때만 「조건 확인」을 요약에 적는다)
    infos.forEach(function (x, i) { if (x.exHit && (rows[i].has_area_condition || rows[i].has_rent_condition)) exCondCount++; });
    // 위험한 쪽 먼저: 걸린 곳 → 목록에 없어도 배제일 수 있는 곳 → 제외 목록에 없는 곳 → 제외 목록에 있는 곳 → 나머지(원래 순서)
    var rank = function (x) { return x.hit ? 0 : x.partialOut ? 1 : x.outHit ? 2 : x.exHit ? 3 : 4; };
    var kindCount = {};
    infos.forEach(function (x) { var l = KIND_LABEL[x.kind]; kindCount[l] = (kindCount[l] || 0) + 1; });
    var parts = [];
    if (hitCount) parts.push("입력하신 업종코드가 걸린 곳 " + hitCount + "건");
    if (partialOutCount) parts.push("입력하신 업종코드가 목록에 없어도 배제일 수 있는 곳 " + partialOutCount + "건");
    if (outHitCount) parts.push("입력하신 업종코드가 제외 목록에 없는 곳 " + outHitCount + "건(원문 확인)");
    if (exHitCount) parts.push("입력하신 업종코드가 제외 목록에 있는 곳 " + exHitCount + "건" + (exCondCount ? "(그 가운데 면적·월세 조건 확인 필요 " + exCondCount + "건)" : ""));
    KIND_ORDER.forEach(function (k) {
      var l = KIND_LABEL[k];
      if (kindCount[l]) { parts.push(l + " " + kindCount[l] + "건"); delete kindCount[l]; }
    });
    out.appendChild(el('<h3 class="result-title">검색 결과 ' + rows.length + "건 — " + parts.join(" · ") + "</h3>"));
    // 결과가 20건을 넘으면 검색어를 좁히라고 안내한다(① 탭의 「결과가 많습니다」와 같은 방식). 결과·카드는 하나도 숨기지 않는다.
    if (rows.length > MANY_RESULTS) {
      out.appendChild(el('<p class="result-msg many-note">검색 결과가 많습니다(' + rows.length + "건). " +
        (tier2FromOffice ? "이 세무서의 곳이 많으니, 건물명·동 이름 검색으로 좁혀 보십시오." : "건물명·동 이름을 더 구체적으로 입력해 보십시오.") + "</p>"));
    }

    var myCodeRaw = myCodeInput.value.trim();
    if (myCodeRaw && !code) {
      out.appendChild(el('<div class="result-msg">업종코드는 숫자 6자리로 입력하시면 제외업종 대조가 가능합니다.</div>'));
    }

    // 카드마다 되풀이되던 주의 글은 결과 위에 한 번만
    out.appendChild(el(
      '<p class="caution shared-caution">※ 각 카드의 이름 목록과 소재지 목록은 따로 표시됩니다. ' +
      "원문 표의 줄바꿈 구조상 이름과 소재지가 순서대로 1:1 대응하지 않을 수 있어, " +
      "억지로 짝을 지어 보여드리지 않습니다. 정확한 대응은 각 카드의 적용범위 원문과 고시 별표 4를 직접 확인하십시오.</p>"
    ));

    var hiddenCards = [];
    // 입력한 업종코드가 걸린 카드 → 제외 목록에 있는 카드 → 나머지(원래 순서) 순. 올린 카드는 접지 않는다.
    var order = rows.map(function (r, i) { return i; }).sort(function (a, b) {
      var ra = rank(infos[a]), rb = rank(infos[b]);
      return (ra - rb) || (a - b);
    });
    var shownCount = hitCount + partialOutCount + outHitCount + exHitCount + FIRST_SHOWN; // 올린 카드 수 + 5 (올린 카드가 원래 보이던 카드를 밀어내 접지 않게)
    order.forEach(function (idx, pos) {
      var row = rows[idx];
      var info = infos[idx];
      var card = document.createElement("div");
      var short = rank(info) < 4; // 업종코드 때문에 맨 앞에 올라온 카드는 짧은 카드로
      card.className = short ? "card card-short" : "card";
      if (!tier2ShowAll && pos >= shownCount) { card.hidden = true; hiddenCards.push(card); }
      var jk = info.jk;

      var badges = "";
      if (row.row_parse_ok === false) {
        badges += '<span class="badge err">원문 확인 필요</span>';
      }
      if (row.names_addresses_count_mismatch) {
        badges += '<span class="badge warn">이름·소재지 순서 불일치 가능</span>';
      }
      if (row.has_area_condition || row.has_rent_condition) {
        badges += '<span class="badge warn">면적·월세 조건부 지역</span>';
      }

      var namesHtml = (row.names || []).filter(function (n) { return n && n.trim(); })
        .map(function (n) { return "<li>" + esc(n.trim()) + "</li>"; }).join("");
      var addrHtml = (row.addresses || []).filter(function (a) { return a && a.trim(); })
        .map(function (a) { return "<li>" + esc(a.trim()) + "</li>"; }).join("");

      var html =
        '<h3>' + esc(row.regional_office) + " · " + esc(row.tax_office) +
        ' <span class="badge no">' + esc(row.category) + "</span></h3>" +
        '<div>' + badges + "</div>";

      if (row.row_parse_ok === false) {
        html +=
          '<p class="caution">이 행은 고시 원문을 읽어 옮기는 과정이 불완전했습니다. ' +
          "아래 내용을 참고용으로만 보시고, 반드시 고시 별표 4 원문을 직접 대조하십시오.</p>";
      }

      var listsHtml = "<p><strong>이름 목록</strong> (건물·상가·동 이름 등)</p>" +
        (namesHtml ? '<ul class="list-inline">' + namesHtml + "</ul>" : "<p>(이름 목록 없음)</p>") +
        "<p><strong>소재지 목록</strong></p>" +
        (addrHtml ? '<ul class="list-inline">' + addrHtml + "</ul>" : "<p>(소재지 목록 없음)</p>");
      if (short) {
        // 짧은 카드: 어느 곳인지 알아볼 첫 이름·첫 소재지 한 줄만 보이고, 긴 목록은 「자세히」 안으로. 경고·결론 글과 적용범위 원문은 접지 않는다.
        // 이름과 소재지는 짝지어 보이지 않는다(원문 표에서 1:1 대응하지 않음 — 결과 위 공통 주의와 같은 뜻). 따로 한 줄씩, 첫 항목 + 「외 N곳」.
        var nameList = (row.names || []).map(function (n) { return n && n.trim(); }).filter(Boolean);
        var addrList = (row.addresses || []).map(function (a) { return a && a.trim(); }).filter(Boolean);
        var oneLine = function (label, list) {
          return list.length ? '<span class="card-where-line">' + label + ": " + esc(list[0]) + (list.length > 1 ? " 외 " + (list.length - 1) + "곳" : "") + "</span>" : "";
        };
        var where = oneLine("이름", nameList) + oneLine("소재지", addrList);
        if (where) html += '<p class="card-where">' + where + "</p>";
        html += '<details class="card-lists"><summary>이름·소재지 목록 자세히(이름 ' + nameList.length + " · 소재지 " + addrList.length + ")</summary>" + listsHtml + "</details>";
      } else {
        html += listsHtml;
      }
      html += "<p><strong>적용범위 원문</strong></p>";
      html += '<div class="raw-block">' + esc(row.scope_raw || "(원문 없음)") + "</div>";

      // 면적·월세 칸. 이 도구는 이 칸으로 계산하지 않는다.
      // 결론 상자가 있는 카드(all/area)에서는 「확인 필요 … 판정을 확정할 수 없습니다」 상자를 빼고,
      // 결론 아래에 「이 칸은 판정에 쓰이지 않는다」 한 줄 + 입력칸을 둔다(결론과 「모른다」가 나란히 보이지 않게).
      var hasAreaRent = !!(row.has_area_condition || row.has_rent_condition);
      var conclFirst = jk.kind === "all" || jk.kind === "area";
      var areaHtml = "", areaAfter = "";
      var AREA_NOTE = "아래 면적·월세 칸은 판정에 쓰이지 않습니다. 원문의 면적·월세 조건과 내 값을 직접 비교하십시오.";
      if (hasAreaRent) {
        var fid = "areaRent_" + idx + "_" + Math.random().toString(36).slice(2, 7);
        var fieldRow =
          '<div class="field-row">' +
          '<label>사업장 면적(㎡)<input type="number" min="0" step="0.1" data-role="area" id="' + fid + '_a"></label>' +
          '<label>월세(만원)<input type="number" min="0" step="0.1" data-role="rent" id="' + fid + '_r"></label>' +
          "</div>";
        if (conclFirst) {
          areaAfter = '<p class="area-note" data-role="areaRentStatus">' + AREA_NOTE + "</p>" + fieldRow;
        } else {
          areaHtml = fieldRow +
            '<p class="caution" data-role="areaRentStatus">확인 필요 — 면적·월세를 입력하지 않으면 판정을 확정할 수 없습니다. ' +
            "위 적용범위 원문에 있는 면적·월세 조건과 입력값을 직접 대조하십시오. " +
            "이 도구는 원문이 자유 서술 형식이라 조건을 자동으로 계산하지 않습니다.</p>";
        }
      }
      html += areaHtml;

      var polarity = row.scope_code_polarity;
      if (polarity === "unknown") {
        // 코드 목록의 의미(포함 vs 배제)를 자동으로 판별하지 못한 행 — 추측해서 보여주지 않는다.
        // 원문이 '전사업자'뿐이거나 '면적 조건 하나 + 전사업자'뿐인 행은 extract.py 가 표지(scope_all)를 달아 둔다.
        // 면적 입력값으로 새로 판정하지 않고 글만 보인다. 표지 없는 행·빈칸 행은 아래 글.
        var quoted = jk.quoted;
        var areaM = jk.areaM;
        if (jk.kind === "all") {
          html +=
            '<p class="caution">이 곳은 고시 원문에 「전사업자」(이 소재지의 모든 사업자)라고만 적혀 있어, ' +
            "업종과 상관없이 지역기준 간이과세 배제 대상에 해당할 수 있습니다. 관할 세무서에 확인해 보십시오.</p>";
        } else if (jk.kind === "area") {
          html +=
            '<p class="caution">이 곳은 고시 원문에 「' + esc(quoted) + "」라고 적혀 있어, " +
            "사업장 면적(공용면적 포함)이 " + esc(areaM[1]) + "㎡ " + esc(areaM[2]) + "이면 업종과 상관없이 지역기준 간이과세 배제 대상에 해당할 수 있습니다. " +
            "관할 세무서에 확인해 보십시오.</p>";
        } else if (!quoted) {
          html +=
            '<p class="caution">원문에 이 곳의 적용범위가 비어 있습니다. 배제 대상인지 관할 세무서에 확인해 보십시오.</p>';
        } else {
          html +=
            '<p class="caution">적용범위의 업종 조건을 자동 판별하지 못했습니다. 위 적용범위 원문을 직접 확인하십시오.</p>';
        }
      } else {
        var isExclude = polarity === "exclude";
        var hasCond = row.has_area_condition || row.has_rent_condition;
        var codeList = isExclude ? row.excluded_codes : row.included_codes;
        var listLabel = isExclude
          ? (hasCond ? "배제에서 빠지는 업종코드(원문 기준, 면적·월세 조건이 붙을 수 있음)" : "이 지역 적용범위에서 제외되는 업종코드")
          : "이 지역에서 배제 대상이 되는 업종코드";

        // 범위 표기(예: "552101∼552104")를 개별 코드로 전개하지 않고, 사용자가 입력한 코드가
        // 그 범위 안에 드는지만 참고용으로 판정한다. 구분자는 여러 종류가 관측된다(∼ ～ 〜).
        // 앞뒤가 6자리 숫자가 아닌 변칙 표기(예: "552～")는 대조 대상에서 제외한다 — 억지로 해석하지 않는다.
        // (대조 계산은 위 rowInfo 에서 — 요약 줄·정렬과 같은 결과를 쓴다.)
        var exactHit = info.exactHit;
        var rangeHits = info.rangeHits;

        // include 인데 머리글 괄호가 "면적이 작으면 빠진다"고 말하는 행(성동 「아래 종목 전사업자 (다만, 16㎡미만 제외)」).
        // 숫자는 extract.py 가 그 괄호에서만 뽑는다. 못 뽑았으면 빈 글 → 숫자 없이 원문 괄호를 보라고 한다.
        var hasProviso = !isExclude && typeof row.scope_area_proviso === "string";
        var provisoText = row.scope_area_proviso
          ? "다만 원문은 " + esc(row.scope_area_proviso) + "이면 빠진다고 적고 있습니다."
          : "다만 면적이 작으면 빠질 수 있으니 위 원문의 괄호 단서를 확인하십시오.";

        // exclude 행: 원문에 나오는 면적·월세 숫자 가운데 "빠지는 쪽"일 수 있는 것(이하·미만 등)만 모은다.
        // 「이상·초과」는 머리글의 배제 대상 쪽 조건이라 뺀다. 어느 업종 숫자인지는 가르지 않는다(원문이 자유 서술).
        var condSeen = {};
        var condList = (String(row.scope_raw || "").replace(/\s+/g, " ")
          .match(/\d+(?:\.\d+)?\s*㎡\s*(?:이하|이상|미만|초과)?|월세\s*\d+(?:\.\d+)?\s*만\s*원\s*(?:이하|이상|미만|초과)?/g) || [])
          .filter(function (c) {
            if (/(이상|초과)$/.test(c)) return false;
            var k = c.replace(/\s/g, ""); if (condSeen[k]) return false; condSeen[k] = 1; return true;
          });
        var condText = condList.length
          ? " 이 행 원문에 나오는 면적·월세 숫자(다른 업종 것이 섞여 있을 수 있음): " + condList.map(esc).join(", ") + "."
          : "";

        // 짧은 카드에서는 긴 코드 목록(7개 넘는 코드·3개 넘는 범위)만 「자세히」 안으로. 경고 글은 접지 않는다.
        var foldCodes = short && ((codeList && codeList.length > 6) || (row.code_ranges && row.code_ranges.length > 3));
        var listP = (codeList && codeList.length) ? "<p><strong>" + listLabel + "</strong>: " + codeList.map(esc).join(", ") + "</p>" : "";
        var rangeP = (row.code_ranges && row.code_ranges.length) ? "<p><strong>범위로 지정된 코드</strong>: " + row.code_ranges.map(esc).join(", ") + "</p>" : "";
        var partialExcludeP = (row.codes_partial && isExclude) ? '<p class="caution">이 목록은 완전하지 않을 수 있습니다. 원문을 함께 확인하십시오.</p>' : "";
        if (foldCodes) {
          html += '<details class="card-lists"><summary>업종코드 목록 자세히</summary>' + listP + rangeP + "</details>" + partialExcludeP;
        } else {
          html += listP + partialExcludeP + rangeP; // 보통 카드는 원래 순서 그대로
        }
        if (info.kind === "partial") {
          // 대상 목록이 원문 대상의 일부뿐일 수 있는 행(코드 없이 업종 이름만 적힌 대상, 쉼표 누락 등) —
          // 입력 코드가 목록에 있든 없든 늘 보인다. 목록에 없다고 "안전"으로 읽히는 것을 막는다.
          var eg = (row.scope_uncoded_targets && row.scope_uncoded_targets.length)
            ? "(예: " + row.scope_uncoded_targets.map(esc).join(" / ") + ")" : "";
          html += '<p class="caution">위 코드 말고도 원문에 적힌 업종 전체' + eg + "가 배제 대상일 수 있습니다. " +
            (code && !exactHit && !rangeHits.length
              ? "입력하신 코드가 목록에 없어도 위 적용범위 원문을 확인하십시오.</p>"
              : "위 적용범위 원문을 함께 확인하십시오.</p>");
        }

        if (exactHit) {
          // 1) 개별 목록에 정확히 일치
          if (isExclude && hasCond) {
            // 면적·월세 조건이 있는 행: 코드만 떼어 "제외될 수 있다"고 하면 조건이 빠져 "나는 빠진다"로 읽힌다.
            html += '<p class="caution">입력하신 업종코드(' + esc(code) + ')는 원문에 배제에서 빠지는 업종으로 적혀 있지만, ' +
              "이 행에는 사업장 면적·월세 조건이 있습니다. 이 업종에 조건이 붙어 있다면 " +
              "<strong>그 조건이 맞을 때만</strong> 빠지고, 맞지 않으면 배제 대상입니다. " +
              "위 원문과 내 사업장을 직접 대조하십시오." + condText + "</p>";
          } else if (hasProviso) {
            html += '<p class="caution">입력하신 업종코드(' + esc(code) + ')가 위 목록에 있습니다. ' +
              "귀하의 업종은 이 지역의 배제 대상입니다. " + provisoText + "</p>";
          } else {
            html += isExclude
              ? ('<p class="caution">입력하신 업종코드(' + esc(code) + ')가 위 제외 목록에 있습니다. ' +
                 "이 지역이라도 귀하의 업종은 지역기준 적용범위에서 제외될 수 있습니다. 원문과 직접 대조하십시오.</p>")
              : ('<p class="caution">입력하신 업종코드(' + esc(code) + ')가 위 목록에 있습니다. ' +
                 "귀하의 업종이 이 지역의 배제 대상에 해당할 수 있습니다(원문 확인 필요).</p>");
          }
        } else if (rangeHits.length) {
          // 2) 개별 목록엔 없지만 범위 표기 안에 들어감 — 확정하지 않고 원문 확인으로 넘긴다.
          var rangeListStr = rangeHits.map(function (r) { return esc(r.raw); }).join(", ");
          html += isExclude
            ? ('<p class="caution">입력하신 업종코드(' + esc(code) + ')가 범위 표기 <strong>' + rangeListStr +
               '</strong> 안에 들어갑니다. 이 범위에 실제로 해당하는지는 확정할 수 없습니다 — 업종코드가 연속 숫자라고 해서 ' +
               '그 사이 코드가 전부 실재하거나 전부 이 제외 범위에 해당한다는 보장이 없습니다. ' +
               '이 지역이라도 귀하의 업종이 제외 범위에 들어갈 수 있습니다. 아래 적용범위 원문을 직접 확인하십시오.</p>')
            : ('<p class="caution">입력하신 업종코드(' + esc(code) + ')가 범위 표기 <strong>' + rangeListStr +
               '</strong> 안에 들어갑니다. 이 범위에 실제로 해당하는지는 확정할 수 없습니다 — 업종코드가 연속 숫자라고 해서 ' +
               '그 사이 코드가 전부 실재하거나 전부 이 배제 대상 범위에 해당한다는 보장이 없습니다. ' +
               '귀하의 업종이 배제 대상 범위에 들어갈 수 있습니다. 아래 적용범위 원문을 직접 확인하십시오.</p>');
          if (hasProviso) {
            html += '<p class="caution">' + provisoText + "</p>";
          } else if (hasCond) {
            html += '<p class="caution">이 행에는 <strong>사업장 면적·월세 조건</strong>도 함께 걸려 있습니다. 범위에 들어가더라도 그 조건까지 확인해야 합니다.</p>';
          }
        } else if (info.outHit) {
          // 2-1) 제외 목록 행인데 입력 코드가 목록에도 범위에도 없음(지휘자 결정 B) — 「목록에 없다 = 안전」으로 읽히지 않게.
          // 범위 표기가 있는 행은 「자동 대조되지 않을 수 있습니다」를 같은 상자 뒤에 붙여 한 상자로(서로 반대로 읽히지 않게, 새 글이 먼저).
          html += '<p class="caution">입력하신 업종코드(' + esc(code) + ')는 위 제외 목록에 없습니다. ' +
            "이 곳은 원문에 적힌 업종 가운데 제외 목록에 든 것만 빠지므로, 위 적용범위 원문에 귀하의 업종이 들어가면 배제 대상에 해당할 수 있습니다. " +
            "관할 세무서에 확인해 보십시오." +
            (row.code_ranges && row.code_ranges.length ? " 범위로 지정된 코드가 있어 자동 대조되지 않을 수 있습니다. 원문을 확인하십시오." : "") + "</p>";
        } else if (row.code_ranges && row.code_ranges.length) {
          // 3) 둘 다 아님(또는 코드 미입력) — 범위 표기가 있으니 자동 대조가 완전하지 않을 수 있음을 알린다.
          html += '<p class="caution">범위로 지정된 코드가 있어 자동 대조되지 않을 수 있습니다. 원문을 확인하십시오.</p>';
        }
      }

      html += areaAfter; // 결론 상자가 있는 카드는 결론 아래에 면적·월세 칸
      card.innerHTML = html;
      out.appendChild(card);

      if (hasAreaRent) {
        var statusEl = card.querySelector('[data-role="areaRentStatus"]');
        var areaEl = card.querySelector('[data-role="area"]');
        var rentEl = card.querySelector('[data-role="rent"]');
        var updateStatus = function () {
          var typed = areaEl.value.trim() || rentEl.value.trim();
          var mine = "입력하신 값(면적 " + (areaEl.value || "미입력") + "㎡, 월세 " + (rentEl.value || "미입력") + "만원)";
          if (conclFirst) {
            statusEl.textContent = typed
              ? mine + "은 판정에 쓰이지 않습니다. 원문의 면적·월세 조건과 내 값을 직접 비교하십시오."
              : AREA_NOTE;
          } else if (typed) {
            statusEl.textContent =
              "확인 필요 — " + mine + "을 위 적용범위 원문과 직접 대조하십시오. " +
              "이 도구는 자유 서술 형식 원문을 자동으로 판정하지 않습니다.";
          } else {
            statusEl.textContent =
              "확인 필요 — 면적·월세를 입력하지 않으면 판정을 확정할 수 없습니다. " +
              "위 적용범위 원문에 있는 면적·월세 조건과 입력값을 직접 대조하십시오.";
          }
        };
        areaEl.addEventListener("input", updateStatus);
        rentEl.addEventListener("input", updateStatus);
      }
    });

    // 5건을 넘으면 나머지는 접어 두고 「더 보기」
    if (hiddenCards.length) {
      var moreBtn = el('<button type="button" class="more-btn">나머지 ' + hiddenCards.length + "건 더 보기</button>");
      moreBtn.addEventListener("click", function () {
        hiddenCards.forEach(function (c) { c.hidden = false; });
        tier2ShowAll = true;
        var firstNew = hiddenCards[0];
        moreBtn.remove();
        firstNew.setAttribute("tabindex", "-1");
        firstNew.focus();
      });
      out.appendChild(moreBtn);
    }

    out.appendChild(el(
      '<p class="caution">※ 이 결과는 지역기준(제5조) 단독 판정입니다. 상단 ①번 종목기준 결과와 합쳐서 ' +
      '하나의 최종 결론으로 보지 마십시오. 제5조 예외 4종에 해당하는 사업자는 지역기준에도 불구하고 ' +
      "간이과세가 적용될 수 있습니다 — 하단 안내를 확인하십시오.</p>"
    ));
  }
})();
