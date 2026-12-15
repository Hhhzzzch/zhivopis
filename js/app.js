(() => {
  const deck = window.DECK;
  const app = document.querySelector("#app");
  const KEY = "sv-paint-v1";

  if (!deck || !Array.isArray(deck.works)) {
    app.textContent = "Не удалось загрузить каталог картин.";
    return;
  }

  const byId = new Map(deck.works.map((work) => [work.id, work]));
  const progress = load();
  let clockId = null;
  let flashId = null;
  const state = {
    view: "home",
    query: "",
    artist: null,
    mode: "look",
    ids: [],
    index: 0,
    revealed: false,
    catalogArtist: "",
    catalogQuery: "",
    pool: null,
    done: false,
    quiz: null,
    light: null,
  };

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      if (!saved.cards) saved.cards = {};
      return saved;
    } catch {
      return { cards: {} };
    }
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(progress));
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));
  }

  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function picturesWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return "картина";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "картины";
    return "картин";
  }

  function formatTitle(title) {
    if (!title) return "";
    if (title.includes("«")) return title;
    return `«${title}»`;
  }

  function status(id) {
    return progress.cards[id]?.status || "new";
  }

  function mark(id, ok) {
    const card = progress.cards[id] || { streak: 0, status: "new", correct: 0, wrong: 0 };
    if (ok) {
      card.correct += 1;
      card.streak += 1;
    } else {
      card.wrong += 1;
      card.streak = 0;
    }
    card.status = card.streak >= 2 ? "known" : "learning";
    progress.cards[id] = card;
    save();
  }

  function worksOf(artist) {
    return deck.works.filter((work) => work.artist === artist);
  }

  function tally(works) {
    let known = 0;
    let learning = 0;
    works.forEach((work) => {
      const value = status(work.id);
      if (value === "known") known += 1;
      else if (value === "learning") learning += 1;
    });
    return { total: works.length, known, learning };
  }

  function mistakes() {
    return deck.works.filter((work) => {
      const card = progress.cards[work.id];
      return card && card.wrong > 0 && card.status !== "known";
    });
  }

  function caption(work) {
    const meta = [work.year, work.extra].filter(Boolean).join(" · ");
    return `
      <div class="caption">
        <p class="who-line">${esc(work.artist)}</p>
        <h2 class="title-line">${esc(formatTitle(work.title))}</h2>
        ${meta ? `<p class="meta">${esc(meta)}</p>` : ""}
      </div>`;
  }

  function mat(work, hideName) {
    const alt = hideName ? "Картина" : `${work.artist}. ${work.title}`;
    const zoom = hideName ? "" : ` data-light="${esc(work.id)}"`;
    return `
      <figure class="mat">
        <img src="${esc(work.src)}" alt="${esc(alt)}"${zoom}>
      </figure>`;
  }

  function tabs(active) {
    const item = (id, label) => `<button type="button" data-tab="${id}" aria-pressed="${active === id}">${label}</button>`;
    return `<nav class="tabs" aria-label="Разделы">${item("home", "Художники")}${item("catalog", "Каталог")}${item("blitz", "Блиц")}</nav>`;
  }

  function clearClocks() {
    if (clockId) clearInterval(clockId);
    if (flashId) clearTimeout(flashId);
    clockId = null;
    flashId = null;
  }

  function render() {
    const view = {
      home: renderHome,
      study: renderStudy,
      setup: renderSetup,
      quiz: renderQuiz,
      result: renderResult,
      catalog: renderCatalog,
      blitz: renderBlitz,
    }[state.view] || renderHome;
    if (clockId) {
      clearInterval(clockId);
      clockId = null;
    }
    app.innerHTML = view();
    if (state.light) app.insertAdjacentHTML("beforeend", lightbox(byId.get(state.light)));
    bind();
    armBlitz();
    const upcoming = state.view === "study" || state.view === "quiz" ? nextWork() : null;
    if (upcoming) {
      const img = new Image();
      img.src = upcoming.src;
    }
  }

  function nextWork() {
    if (state.view === "study") return byId.get(state.ids[state.index + 1]);
    if (state.view === "quiz" && state.quiz) return byId.get(state.quiz.ids[state.quiz.index + 1]);
    if (state.view === "blitz" && state.blitz) return byId.get(state.blitz.ids[state.blitz.index + 1]);
    return null;
  }

  function renderHome() {
    const all = tally(deck.works);
    const pct = all.total ? Math.round((all.known / all.total) * 100) : 0;
    const missed = mistakes().length;
    const query = state.query.trim().toLowerCase();
    const artists = deck.artists
      .map((name, index) => ({ name, index, stat: tally(worksOf(name)) }))
      .filter((item) => !query || item.name.toLowerCase().includes(query));
    return `
      <main class="wrap">
        ${tabs("home")}
        <header class="top">
          <div>
            <p class="kicker">курс · живопись</p>
            <h1>Серебряный век</h1>
            <p class="lede">Смотрите картину и называйте автора и название. Архитектура и скульптура сюда не входят.</p>
          </div>
          <div class="scorebox">
            <strong>${all.known} из ${all.total}</strong>
            <span>выучено · ${deck.artists.length} художников</span>
            <div class="meter" aria-hidden="true"><i style="width:${pct}%"></i></div>
          </div>
        </header>
        <div class="actions">
          <button class="btn primary" data-exam>Экзамен</button>
          <button class="btn" data-catalog>Каталог</button>
          <button class="btn" data-mistakes ${missed ? "" : "disabled"}>Ошибки${missed ? ` · ${missed}` : ""}</button>
          <button class="btn ghost" data-reset>Сбросить прогресс</button>
        </div>
        <p class="hint">Картина считается выученной после двух верных ответов подряд. Список идёт в порядке курса.</p>
        <div class="searchline">
          <input id="q" type="search" placeholder="Найти художника" value="${esc(state.query)}" autocomplete="off">
        </div>
        <div class="artists">
          ${artists.length ? artists.map((item) => artistRow(item)).join("") : `<p class="empty">Такого художника в курсе нет.</p>`}
        </div>
      </main>`;
  }

  function artistRow(item) {
    const pct = item.stat.total ? Math.round((item.stat.known / item.stat.total) * 100) : 0;
    return `
      <button class="artist${item.stat.known === item.stat.total ? " done" : ""}" data-open="${esc(item.name)}">
        <span class="num">${String(item.index + 1).padStart(2, "0")}</span>
        <span>
          <span class="name">${esc(item.name)}</span>
          <span class="bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
        </span>
        <span class="count">${item.stat.known}/${item.stat.total}</span>
      </button>`;
  }

  function renderStudy() {
    if (state.done) {
      const works = state.ids.map((id) => byId.get(id));
      const stat = tally(works);
      return `
        <main class="wrap">
          <section class="result">
            <p class="kicker">набор пройден</p>
            <h2>${esc(state.artist || "Подборка")}</h2>
            <p class="lede">Выучено ${stat.known} из ${stat.total}. Два верных ответа подряд закрепляют картину.</p>
            <div class="actions">
              <button class="btn primary" data-check>Проверить</button>
              <button class="btn" data-again>Пройти ещё раз</button>
              <button class="btn ghost" data-home>К художникам</button>
            </div>
          </section>
        </main>`;
    }
    const work = byId.get(state.ids[state.index]);
    if (!work) return renderHome();
    const show = state.mode === "look" || state.revealed;
    const place = `${state.index + 1} / ${state.ids.length}`;
    return `
      <main class="wrap">
        <button class="back" data-home>← К художникам</button>
        <div class="study-head">
          <div>
            <h2>${esc(state.artist || "Подборка")}</h2>
            <p class="hint">${place}</p>
          </div>
          <div class="seg" role="group" aria-label="Режим">
            <button type="button" data-mode="look" aria-pressed="${state.mode === "look"}">Смотреть</button>
            <button type="button" data-mode="recall" aria-pressed="${state.mode === "recall"}">Вспоминать</button>
            <button type="button" data-check>Проверить</button>
          </div>
        </div>
        ${mat(work, !show)}
        ${show ? caption(work) : `<p class="prompt">Кто автор и как называется картина?</p>`}
        <div class="actions">
          ${studyActions(show)}
        </div>
        <p class="hint">Пробел показывает ответ. Стрелки листают. Картину можно нажать и рассмотреть.</p>
      </main>`;
  }

  function studyActions(show) {
    if (state.mode === "look") {
      return `
        <button class="btn" data-prev ${state.index === 0 ? "disabled" : ""}>Назад</button>
        <button class="btn primary" data-next>${state.index === state.ids.length - 1 ? "К началу" : "Дальше"}</button>`;
    }
    if (!show) {
      return `<button class="btn primary" data-reveal>Показать ответ</button>`;
    }
    return `
      <button class="btn" data-grade="0">Не помню</button>
      <button class="btn primary" data-grade="1">Помню</button>
      <button class="btn ghost" data-shuffle>Перемешать</button>`;
  }

  function currentPool() {
    if (state.pool && state.pool.length) return state.pool;
    if (state.artist && deck.artists.includes(state.artist)) return worksOf(state.artist);
    return deck.works;
  }

  function renderSetup() {
    const pool = currentPool();
    const single = pool.every((work) => work.artist === pool[0].artist);
    const both = single ? "" : "checked";
    const titleOnly = single ? "checked" : "";
    return `
      <main class="wrap">
        <button class="back" data-back>← Назад</button>
        <form class="setup" data-setup>
          <h2>Проверка</h2>
          <p class="lede">${esc(state.artist || "Все художники курса")} · ${pool.length} ${picturesWord(pool.length)}</p>
          <fieldset class="field">
            <legend>Что спрашивать</legend>
            <label><input type="radio" name="ask" value="both" ${both}> автора и название</label>
            <label><input type="radio" name="ask" value="title" ${titleOnly}> только название</label>
            <label><input type="radio" name="ask" value="author"> только автора</label>
          </fieldset>
          <fieldset class="field">
            <legend>Сколько картин</legend>
            ${[...new Set([10, 20, pool.length].filter((value) => value > 0 && value <= pool.length))].map((value, index) => `
              <label><input type="radio" name="count" value="${value}" ${index === 0 ? "checked" : ""}> ${value === pool.length ? "все" : value}</label>
            `).join("")}
          </fieldset>
          <button class="btn primary" type="submit">Начать</button>
        </form>
      </main>`;
  }

  function renderQuiz() {
    const quiz = state.quiz;
    const work = byId.get(quiz.ids[quiz.index]);
    const locked = quiz.phase === "reveal";
    const askingAuthor = quiz.step === "author";
    const prompt = askingAuthor ? "Кто автор?" : "Как называется?";
    const authorLine = quiz.ask === "both" && quiz.step === "title" && !locked
      ? `<p class="stepnote">Автор: <b>${esc(work.artist)}</b>${quiz.authorOk === false ? " · ответ не совпал" : ""}</p>`
      : "";
    return `
      <main class="wrap">
        <div class="quiz-head">
          <button class="back" data-home>← Прервать</button>
          <p class="hint">${quiz.index + 1} / ${quiz.ids.length} · верно ${quiz.score}</p>
        </div>
        ${mat(work, !locked)}
        ${locked ? "" : `<p class="prompt">${prompt}</p>`}
        ${authorLine}
        ${locked ? "" : `
          <div class="choices">
            ${quiz.options.map((option, index) => choiceButton(option, index, work, false, askingAuthor)).join("")}
            <button class="choice" data-pick="-1">Не помню</button>
          </div>`}
        ${locked ? `<p class="stepnote">${quiz.misses.some((miss) => miss.id === work.id) ? "Неверно. Запомните подпись." : "Верно."}</p>${caption(work)}<div class="actions"><button class="btn primary" data-quiz-next>Дальше</button></div>` : ""}
      </main>`;
  }

  function choiceButton(option, index, work, locked, askingAuthor) {
    const correct = askingAuthor ? option === work.artist : option === work.title;
    const picked = quizPickedIs(index);
    let cls = "choice";
    if (locked && correct) cls += " right";
    if (locked && picked && !correct) cls += " wrong";
    const label = askingAuthor ? option : formatTitle(option);
    return `<button class="${cls}" data-pick="${index}" ${locked ? "disabled" : ""}>${esc(label)}</button>`;
  }

  function quizPickedIs(index) {
    return state.quiz.picked === index;
  }

  function renderResult() {
    const quiz = state.quiz;
    const perfect = quiz.misses.length === 0;
    return `
      <main class="wrap">
        ${tabs(quiz.kind === "blitz" ? "blitz" : "home")}
        <section class="result">
          <p class="kicker">${quiz.kind === "blitz" ? "блиц" : "результат"}</p>
          <h2>${quiz.score} из ${quiz.ids.length}</h2>
          <p class="lede">${perfect ? "Этот набор назван без ошибок." : "Эти картины стоит посмотреть ещё раз."}</p>
          <div class="misses">
            ${quiz.misses.map((miss) => missRow(miss)).join("")}
          </div>
          <div class="actions">
            ${quiz.misses.length ? `<button class="btn primary" data-review-misses>Повторить ошибки</button>` : ""}
            <button class="btn" data-home>К художникам</button>
            <button class="btn ghost" data-retry>Ещё раз</button>
          </div>
        </section>
      </main>`;
  }

  function missRow(miss) {
    const work = byId.get(miss.id);
    return `
      <button class="miss" data-light="${esc(work.id)}">
        <img src="${esc(work.thumb)}" alt="">
        <span>
          <b>${esc(formatTitle(work.title))}</b>
          <span class="meta">${esc(work.artist)}${work.year ? ` · ${esc(work.year)}` : ""}</span>
        </span>
      </button>`;
  }

  function renderBlitz() {
    if (!state.blitz) {
      return `
        <main class="wrap">
          ${tabs("blitz")}
          <p class="kicker">все картины</p>
          <h1>Блиц</h1>
          <p class="lede">${deck.works.length} ${picturesWord(deck.works.length)} вперемешку. Сначала автор — 12 секунд, затем название — 18 секунд. Засчитан ответ, только если верны оба.</p>
          <div class="actions">
            <button class="btn primary" data-blitz-start>Начать блиц</button>
          </div>
        </main>`;
    }
    const blitz = state.blitz;
    const work = byId.get(blitz.ids[blitz.index]);
    if (blitz.phase === "flash") {
      return `
        <main class="wrap">
          <div class="quiz-head">
            <button class="back" data-blitz-stop>Стоп</button>
            <p class="hint">${blitz.index + 1} / ${blitz.ids.length} · верно ${blitz.score}</p>
          </div>
          ${mat(work, true)}
          <p class="stepnote">${blitz.ok ? "Верно." : "Неверно. Запомните подпись."}</p>
          ${caption(work)}
        </main>`;
    }
    const askingAuthor = blitz.step === "author";
    const authorLine = askingAuthor ? "" : `<p class="stepnote">Автор: <b>${esc(work.artist)}</b>${blitz.authorOk ? "" : " · ответ не совпал"}</p>`;
    return `
      <main class="wrap">
        <div class="quiz-head">
          <button class="back" data-blitz-stop>Стоп</button>
          <p class="clocknum" data-clock>${blitz.limit}</p>
          <p class="hint">${blitz.index + 1} / ${blitz.ids.length} · верно ${blitz.score}</p>
        </div>
        <div class="clock" aria-hidden="true"><i data-clockbar></i></div>
        ${mat(work, true)}
        <p class="prompt">${askingAuthor ? "Кто автор?" : "Как называется?"}</p>
        ${authorLine}
        <div class="choices">
          ${blitz.options.map((option, index) => {
            const label = askingAuthor ? option : formatTitle(option);
            return `<button class="choice" data-blitz-pick="${index}">${esc(label)}</button>`;
          }).join("")}
          <button class="choice" data-blitz-pick="-1">Не помню</button>
        </div>
      </main>`;
  }

  function renderCatalog() {
    const query = state.catalogQuery.trim().toLowerCase();
    const works = deck.works.filter((work) => {
      if (state.catalogArtist && work.artist !== state.catalogArtist) return false;
      if (!query) return true;
      return `${work.artist} ${work.title}`.toLowerCase().includes(query);
    });
    return `
      <main class="wrap">
        ${tabs("catalog")}
        <div class="study-head">
          <h2>Каталог</h2>
          <p class="hint">${works.length} ${picturesWord(works.length)}</p>
        </div>
        <div class="searchline">
          <input id="cq" type="search" placeholder="Автор или название" value="${esc(state.catalogQuery)}">
          <select id="ca">
            <option value="">Все художники</option>
            ${deck.artists.map((name) => `<option value="${esc(name)}" ${name === state.catalogArtist ? "selected" : ""}>${esc(name)}</option>`).join("")}
          </select>
        </div>
        <div class="grid">
          ${works.map((work) => `
            <button class="tile${status(work.id) === "known" ? " known" : ""}" data-light="${esc(work.id)}">
              <span class="ph"><img src="${esc(work.thumb)}" alt="${esc(work.title)}" loading="lazy"></span>
              <b>${esc(formatTitle(work.title))}</b>
              <span>${esc(work.artist)}</span>
            </button>`).join("")}
        </div>
      </main>`;
  }

  function lightbox(work) {
    if (!work) return "";
    return `
      <div class="light" data-close>
        <figure>
          <button class="x" data-close type="button" aria-label="Закрыть">×</button>
          <img src="${esc(work.src)}" alt="${esc(`${work.artist}. ${work.title}`)}">
          ${caption(work)}
          <div class="actions">
            <button class="btn" data-grade-light="0">Не помню</button>
            <button class="btn primary" data-grade-light="1">Помню</button>
          </div>
        </figure>
      </div>`;
  }

  function bind() {
    const on = (sel, event, fn) => {
      app.querySelectorAll(sel).forEach((node) => node.addEventListener(event, fn));
    };
    on("[data-tab]", "click", (event) => gotoTab(event.currentTarget.dataset.tab));
    on("[data-home]", "click", () => gotoTab("home"));
    on("[data-catalog]", "click", () => gotoTab("catalog"));
    on("[data-blitz-start]", "click", startBlitz);
    on("[data-blitz-stop]", "click", stopBlitz);
    on("[data-blitz-pick]", "click", (event) => blitzPick(Number(event.currentTarget.dataset.blitzPick)));
    on("[data-open]", "click", (event) => openArtist(event.currentTarget.dataset.open));
    on("[data-exam]", "click", () => openSetup(null));
    on("[data-check]", "click", () => openSetup(state.artist, state.ids.map((id) => byId.get(id))));
    on("[data-again]", "click", () => {
      state.done = false;
      state.index = 0;
      state.revealed = false;
      state.mode = "recall";
      render();
    });
    on("[data-back]", "click", () => {
      state.view = state.ids.length ? "study" : "home";
      render();
    });
    on("[data-mode]", "click", (event) => {
      state.mode = event.currentTarget.dataset.mode;
      state.revealed = false;
      render();
    });
    on("[data-reveal]", "click", () => { state.revealed = true; render(); });
    on("[data-next]", "click", () => step(1));
    on("[data-prev]", "click", () => step(-1));
    on("[data-grade]", "click", (event) => gradeAndNext(event.currentTarget.dataset.grade === "1"));
    on("[data-shuffle]", "click", () => {
      state.ids = shuffle(state.ids);
      state.index = 0;
      state.revealed = false;
      render();
    });
    on("[data-mistakes]", "click", () => openWorks(mistakes(), "Ошибки", "recall"));
    on("[data-reset]", "click", () => {
      if (!confirm("Сбросить весь прогресс на этом компьютере?")) return;
      progress.cards = {};
      save();
      render();
    });
    on("[data-setup]", "submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startQuiz(data.get("ask"), Number(data.get("count")));
    });
    on("[data-pick]", "click", (event) => pickOption(Number(event.currentTarget.dataset.pick)));
    on("[data-quiz-next]", "click", advanceQuiz);
    on("[data-retry]", "click", () => {
      if (state.quiz && state.quiz.kind === "blitz") startBlitz();
      else openSetup(state.quiz.artist);
    });
    on("[data-review-misses]", "click", () => {
      openWorks(state.quiz.misses.map((miss) => byId.get(miss.id)), "Ошибки проверки", "recall");
    });
    on("[data-light]", "click", (event) => {
      state.light = event.currentTarget.dataset.light;
      render();
    });
    on("[data-close]", "click", (event) => {
      if (event.target !== event.currentTarget) return;
      state.light = null;
      render();
    });
    on("[data-grade-light]", "click", (event) => {
      mark(state.light, event.currentTarget.dataset.gradeLight === "1");
      state.light = null;
      render();
    });
    const search = document.querySelector("#q");
    if (search) {
      search.addEventListener("input", () => {
        state.query = search.value;
        const caret = search.selectionStart;
        render();
        const again = document.querySelector("#q");
        if (again) {
          again.focus();
          again.setSelectionRange(caret, caret);
        }
      });
    }
    const catalogQ = document.querySelector("#cq");
    const catalogA = document.querySelector("#ca");
    if (catalogQ) {
      catalogQ.addEventListener("input", () => {
        state.catalogQuery = catalogQ.value;
        render();
        const again = document.querySelector("#cq");
        if (again) again.focus();
      });
    }
    if (catalogA) {
      catalogA.addEventListener("change", () => {
        state.catalogArtist = catalogA.value;
        render();
      });
    }
    document.onkeydown = onKey;
  }

  function onKey(event) {
    if (event.target.matches("input, textarea, select")) return;
    if (state.light && event.key === "Escape") {
      state.light = null;
      render();
      return;
    }
    if (state.view === "study") {
      if (event.key === "ArrowRight") step(1);
      if (event.key === "ArrowLeft" && state.mode === "look") step(-1);
      if (event.key === " " && state.mode === "recall" && !state.revealed) {
        event.preventDefault();
        state.revealed = true;
        render();
      }
      if (state.mode === "recall" && state.revealed && (event.key === "1" || event.key === "2")) {
        gradeAndNext(event.key === "2");
      }
    }
    if (state.view === "quiz" && state.quiz) {
      if (state.quiz.phase !== "reveal" && ["1", "2", "3", "4"].includes(event.key)) {
        pickOption(Number(event.key) - 1);
      } else if (state.quiz.phase === "reveal" && (event.key === "Enter" || event.key === "ArrowRight")) {
        advanceQuiz();
      }
    }
    if (state.view === "blitz" && state.blitz && state.blitz.phase === "ask" && ["1", "2", "3", "4"].includes(event.key)) {
      blitzPick(Number(event.key) - 1);
    }
  }

  function gotoTab(name) {
    clearClocks();
    state.light = null;
    state.blitz = null;
    state.view = name === "catalog" || name === "blitz" ? name : "home";
    render();
  }

  function armBlitz() {
    const blitz = state.blitz;
    if (state.view !== "blitz" || !blitz || blitz.phase !== "ask") return;
    const limit = blitz.limit * 1000;
    const started = Date.now();
    const tick = () => {
      const left = Math.max(0, limit - (Date.now() - started));
      const clock = document.querySelector("[data-clock]");
      const bar = document.querySelector("[data-clockbar]");
      if (clock) clock.textContent = String(Math.ceil(left / 1000));
      if (bar) bar.style.width = `${(left / limit) * 100}%`;
      if (left <= 0) {
        clearInterval(clockId);
        clockId = null;
        blitzPick(-1);
      }
    };
    tick();
    clockId = setInterval(tick, 200);
  }

  function startBlitz() {
    clearClocks();
    state.blitz = {
      ids: shuffle(deck.works.map((work) => work.id)),
      index: 0,
      step: "author",
      phase: "ask",
      options: [],
      authorOk: null,
      titleOk: null,
      score: 0,
      answered: 0,
      misses: [],
      limit: 12,
      ok: false,
    };
    prepareBlitzStep();
    state.view = "blitz";
    state.light = null;
    render();
  }

  function prepareBlitzStep() {
    const blitz = state.blitz;
    const work = byId.get(blitz.ids[blitz.index]);
    blitz.phase = "ask";
    blitz.limit = blitz.step === "author" ? 12 : 18;
    blitz.options = blitz.step === "author" ? authorOptions(work) : titleOptions(work);
  }

  function blitzPick(index) {
    const blitz = state.blitz;
    if (!blitz || blitz.phase !== "ask") return;
    if (index >= blitz.options.length) return;
    clearClocks();
    const work = byId.get(blitz.ids[blitz.index]);
    const choice = blitz.options[index];
    if (blitz.step === "author") {
      blitz.authorOk = index >= 0 && choice === work.artist;
      blitz.step = "title";
      prepareBlitzStep();
      render();
      return;
    }
    blitz.titleOk = index >= 0 && choice === work.title;
    const ok = Boolean(blitz.authorOk && blitz.titleOk);
    if (ok) blitz.score += 1;
    else blitz.misses.push({ id: work.id });
    blitz.answered += 1;
    blitz.ok = ok;
    blitz.phase = "flash";
    mark(work.id, ok);
    render();
    flashId = setTimeout(() => {
      flashId = null;
      if (state.view !== "blitz" || state.blitz !== blitz) return;
      if (blitz.index >= blitz.ids.length - 1) {
        finishBlitz();
        return;
      }
      blitz.index += 1;
      blitz.step = "author";
      blitz.authorOk = null;
      blitz.titleOk = null;
      prepareBlitzStep();
      render();
    }, 1100);
  }

  function stopBlitz() {
    clearClocks();
    if (!state.blitz || state.blitz.answered === 0) {
      state.blitz = null;
      state.view = "blitz";
      render();
      return;
    }
    finishBlitz();
  }

  function finishBlitz() {
    clearClocks();
    const blitz = state.blitz;
    state.quiz = {
      kind: "blitz",
      score: blitz.score,
      ids: blitz.ids.slice(0, blitz.answered),
      misses: blitz.misses,
      artist: "Блиц",
    };
    state.blitz = null;
    state.view = "result";
    render();
  }

  function openArtist(name) {
    openWorks(worksOf(name), name, "look");
  }

  function openWorks(works, label, mode) {
    if (!works.length) return;
    state.artist = label;
    state.pool = works;
    state.mode = mode;
    state.ids = works.map((work) => work.id);
    state.index = 0;
    state.revealed = false;
    state.done = false;
    state.view = "study";
    state.light = null;
    render();
  }

  function openSetup(artist, pool) {
    state.artist = artist;
    state.pool = pool || null;
    state.view = "setup";
    state.light = null;
    render();
  }

  function step(dir) {
    if (state.mode === "recall" && !state.revealed && dir > 0) {
      state.revealed = true;
      render();
      return;
    }
    let next = state.index + dir;
    if (next >= state.ids.length) next = 0;
    if (next < 0) return;
    state.index = next;
    state.revealed = false;
    render();
  }

  function gradeAndNext(ok) {
    const id = state.ids[state.index];
    mark(id, ok);
    if (state.index >= state.ids.length - 1) {
      state.done = true;
      render();
      return;
    }
    state.index += 1;
    state.revealed = false;
    render();
  }

  function startQuiz(ask, count) {
    const pool = currentPool();
    const ids = shuffle(pool).slice(0, Math.min(count, pool.length)).map((work) => work.id);
    state.quiz = {
      ids,
      index: 0,
      ask,
      step: ask === "title" ? "title" : "author",
      phase: "ask",
      options: [],
      picked: null,
      authorOk: null,
      titleOk: null,
      score: 0,
      misses: [],
      artist: state.artist,
      count,
    };
    prepareStep();
    state.view = "quiz";
    render();
  }

  function prepareStep() {
    const quiz = state.quiz;
    const work = byId.get(quiz.ids[quiz.index]);
    quiz.phase = "ask";
    quiz.picked = null;
    quiz.options = quiz.step === "author" ? authorOptions(work) : titleOptions(work);
  }

  function authorOptions(work) {
    const others = shuffle(deck.artists.filter((name) => name !== work.artist)).slice(0, 3);
    return shuffle([work.artist, ...others]);
  }

  function titleOptions(work) {
    const seen = new Set([work.title]);
    const titles = [];
    const same = shuffle(deck.works.filter((item) => item.artist === work.artist));
    const rest = shuffle(deck.works.filter((item) => item.artist !== work.artist));
    [...same, ...rest].some((item) => {
      if (seen.has(item.title)) return false;
      seen.add(item.title);
      titles.push(item.title);
      return titles.length === 3;
    });
    return shuffle([work.title, ...titles]);
  }

  function pickOption(index) {
    const quiz = state.quiz;
    if (quiz.phase === "reveal") return;
    if (index >= quiz.options.length) return;
    const work = byId.get(quiz.ids[quiz.index]);
    const choice = quiz.options[index];
    if (quiz.step === "author") {
      quiz.authorOk = index >= 0 && choice === work.artist;
      if (quiz.ask === "both") {
        quiz.step = "title";
        prepareStep();
        render();
        return;
      }
    } else {
      quiz.titleOk = index >= 0 && choice === work.title;
    }
    quiz.picked = index;
    quiz.phase = "reveal";
    const needAuthor = quiz.ask !== "title";
    const needTitle = quiz.ask !== "author";
    const ok = (!needAuthor || quiz.authorOk) && (!needTitle || quiz.titleOk);
    if (ok) quiz.score += 1;
    else quiz.misses.push({ id: work.id });
    mark(work.id, ok);
    render();
  }

  function advanceQuiz() {
    const quiz = state.quiz;
    if (quiz.index >= quiz.ids.length - 1) {
      state.view = "result";
      render();
      return;
    }
    quiz.index += 1;
    quiz.authorOk = null;
    quiz.titleOk = null;
    quiz.step = quiz.ask === "title" ? "title" : "author";
    prepareStep();
    render();
  }

  render();
})();
