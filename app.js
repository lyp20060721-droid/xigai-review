(() => {
  const bank = window.QUESTION_BANK;
  const questions = bank.questions;
  const STORAGE_KEY = "xigai-review-v1";
  const typeLabels = { single: "单选题", multiple: "多选题", judge: "判断题", short: "简答题", essay: "论述题" };
  const state = loadState();
  let session = null;
  let selectedChapters = new Set(bank.chapters.map(item => item.number));
  let selectedTypes = new Set(Object.keys(typeLabels));

  function loadState() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { records: {}, studyDates: [] };
    } catch {
      return { records: {}, studyDates: [] };
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function recordFor(id) {
    if (!state.records[id]) state.records[id] = { attempts: 0, correct: 0, wrong: 0, activeMistake: false, recoveryStreak: 0 };
    return state.records[id];
  }

  function showView(name) {
    document.querySelectorAll(".view").forEach(el => el.classList.remove("active"));
    document.getElementById(`${name}-view`).classList.add("active");
    document.querySelectorAll(".nav-btn").forEach(el => el.classList.toggle("active", el.dataset.view === name));
    if (name === "home") renderDashboard();
    if (name === "mistakes") renderMistakes();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));

  function renderDashboard() {
    const records = Object.values(state.records);
    const attempts = records.reduce((sum, r) => sum + r.attempts, 0);
    const correct = records.reduce((sum, r) => sum + r.correct, 0);
    const practiced = records.filter(r => r.attempts > 0).length;
    const mistakes = records.filter(r => r.activeMistake).length;
    document.getElementById("total-attempts").textContent = attempts;
    document.getElementById("practiced-count").textContent = practiced;
    document.getElementById("question-total").textContent = `共 ${questions.length} 题`;
    document.getElementById("active-mistakes").textContent = mistakes;
    document.getElementById("mastery-rate").textContent = attempts ? `${Math.round(correct / attempts * 100)}%` : "0%";
    document.getElementById("study-days").textContent = `${state.studyDates.length} 天`;

    const container = document.getElementById("chapter-progress");
    container.innerHTML = bank.chapters.map(chapter => {
      const ids = questions.filter(q => q.chapter === chapter.number).map(q => q.id);
      const chapterRecords = ids.map(id => state.records[id]).filter(Boolean);
      const a = chapterRecords.reduce((sum, r) => sum + r.attempts, 0);
      const c = chapterRecords.reduce((sum, r) => sum + r.correct, 0);
      const rate = a ? Math.round(c / a * 100) : 0;
      return `<div class="chapter-row"><span>${escapeHtml(chapter.title)}</span><small>${a ? rate + "%" : "未练习"}</small><div class="meter"><i style="width:${rate}%"></i></div></div>`;
    }).join("");
  }

  function renderSetup() {
    const chapterEl = document.getElementById("chapter-selector");
    chapterEl.innerHTML = bank.chapters.map(chapter =>
      `<button class="chip selected" data-chapter="${chapter.number}">${chapter.number === 0 ? "导论" : "第" + chapter.number + "章"}</button>`
    ).join("");
    chapterEl.addEventListener("click", event => {
      const button = event.target.closest("[data-chapter]");
      if (!button) return;
      const number = Number(button.dataset.chapter);
      if (selectedChapters.has(number)) selectedChapters.delete(number); else selectedChapters.add(number);
      button.classList.toggle("selected");
    });

    const availableTypes = [...new Set(questions.map(q => q.type))];
    const typeEl = document.getElementById("type-selector");
    typeEl.innerHTML = availableTypes.map(type => `<button class="chip selected" data-type="${type}">${typeLabels[type]}</button>`).join("");
    typeEl.addEventListener("click", event => {
      const button = event.target.closest("[data-type]");
      if (!button) return;
      const type = button.dataset.type;
      if (selectedTypes.has(type)) selectedTypes.delete(type); else selectedTypes.add(type);
      button.classList.toggle("selected");
    });
  }

  document.getElementById("toggle-chapters").addEventListener("click", () => {
    const allSelected = selectedChapters.size === bank.chapters.length;
    selectedChapters = new Set(allSelected ? [] : bank.chapters.map(item => item.number));
    document.querySelectorAll("[data-chapter]").forEach(button => button.classList.toggle("selected", !allSelected));
  });

  document.getElementById("quick-start").addEventListener("click", () => startSession(shuffle([...questions]).slice(0, 20), "随机练习"));
  document.getElementById("start-custom").addEventListener("click", () => {
    let pool = questions.filter(q => selectedChapters.has(q.chapter) && selectedTypes.has(q.type));
    if (!pool.length) return alert("请至少选择一个章节和一种题型。");
    if (document.getElementById("question-order").value === "random") pool = shuffle([...pool]);
    const count = document.getElementById("question-count").value;
    if (count !== "all") pool = pool.slice(0, Number(count));
    startSession(pool, "自定义练习");
  });

  function startSession(items, title) {
    if (!items.length) return alert("当前没有可练习的题目。");
    session = { items, index: 0, correct: 0, wrong: 0, wrongItems: [], selected: new Set(), answered: false, title };
    showView("quiz");
    renderQuestion();
  }

  function renderQuestion() {
    const q = session.items[session.index];
    session.selected = new Set();
    session.answered = false;
    document.getElementById("quiz-counter").textContent = `${session.index + 1} / ${session.items.length}`;
    document.getElementById("quiz-progress-bar").style.width = `${session.index / session.items.length * 100}%`;
    document.getElementById("question-chapter").textContent = q.chapterTitle;
    document.getElementById("question-type").textContent = typeLabels[q.type];
    document.getElementById("question-text").textContent = q.question;
    document.getElementById("question-hint").textContent = q.type === "multiple" ? "可选择多个答案" : ["short", "essay"].includes(q.type) ? "先回忆作答，再对照参考答案自评" : "请选择一个答案";
    const optionsEl = document.getElementById("options");
    optionsEl.innerHTML = q.options.map(option => `<button class="option" data-key="${option.key}"><b>${option.key}</b><span>${escapeHtml(option.text)}</span></button>`).join("");
    optionsEl.classList.toggle("hidden", !q.options.length);
    document.getElementById("written-area").classList.toggle("hidden", q.options.length > 0);
    document.getElementById("written-note").value = "";
    document.getElementById("feedback").className = "feedback hidden";
    document.getElementById("feedback").innerHTML = "";
    document.getElementById("submit-answer").classList.remove("hidden");
    document.getElementById("submit-answer").disabled = q.options.length > 0;
    document.getElementById("next-question").classList.add("hidden");
  }

  document.getElementById("options").addEventListener("click", event => {
    if (session.answered) return;
    const button = event.target.closest(".option");
    if (!button) return;
    const q = session.items[session.index];
    const key = button.dataset.key;
    if (q.type === "multiple") {
      if (session.selected.has(key)) session.selected.delete(key); else session.selected.add(key);
    } else {
      session.selected.clear();
      session.selected.add(key);
    }
    document.querySelectorAll(".option").forEach(el => el.classList.toggle("selected", session.selected.has(el.dataset.key)));
    document.getElementById("submit-answer").disabled = !session.selected.size;
  });

  document.getElementById("submit-answer").addEventListener("click", () => {
    const q = session.items[session.index];
    if (["short", "essay"].includes(q.type)) return revealWrittenAnswer(q);
    gradeObjective(q);
  });

  function gradeObjective(q) {
    session.answered = true;
    const given = [...session.selected].sort().join("");
    const expected = q.answer.split("").sort().join("");
    const isCorrect = given === expected;
    applyResult(q, isCorrect);
    document.querySelectorAll(".option").forEach(el => {
      const key = el.dataset.key;
      if (q.answer.includes(key)) el.classList.add("correct");
      if (session.selected.has(key) && !q.answer.includes(key)) el.classList.add("wrong");
      el.classList.remove("selected");
    });
    showFeedback(isCorrect, `正确答案：${q.answer}`);
    finishQuestionControls();
  }

  function revealWrittenAnswer(q) {
    session.answered = true;
    const feedback = document.getElementById("feedback");
    feedback.className = "feedback";
    feedback.innerHTML = `<strong>参考答案</strong>${escapeHtml(q.answer || "原题库未提供参考答案。")}<div class="self-grade"><button data-grade="correct">我答对了</button><button data-grade="wrong">还没掌握</button></div>`;
    document.getElementById("submit-answer").classList.add("hidden");
  }

  document.getElementById("feedback").addEventListener("click", event => {
    const button = event.target.closest("[data-grade]");
    if (!button) return;
    const q = session.items[session.index];
    applyResult(q, button.dataset.grade === "correct");
    document.querySelector(".self-grade").remove();
    finishQuestionControls();
  });

  function applyResult(q, isCorrect) {
    const record = recordFor(q.id);
    record.attempts++;
    if (isCorrect) {
      record.correct++;
      session.correct++;
      if (record.activeMistake) {
        record.recoveryStreak++;
        if (record.recoveryStreak >= 2) record.activeMistake = false;
      }
    } else {
      record.wrong++;
      record.activeMistake = true;
      record.recoveryStreak = 0;
      session.wrong++;
      session.wrongItems.push(q);
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!state.studyDates.includes(today)) state.studyDates.push(today);
    saveState();
  }

  function showFeedback(isCorrect, text) {
    const feedback = document.getElementById("feedback");
    feedback.className = `feedback ${isCorrect ? "" : "wrong-feedback"}`;
    feedback.innerHTML = `<strong>${isCorrect ? "回答正确" : "这题需要再巩固"}</strong>${escapeHtml(text)}`;
  }

  function finishQuestionControls() {
    document.getElementById("submit-answer").classList.add("hidden");
    const next = document.getElementById("next-question");
    next.textContent = session.index === session.items.length - 1 ? "查看结果" : "下一题";
    next.classList.remove("hidden");
  }

  document.getElementById("next-question").addEventListener("click", () => {
    if (session.index < session.items.length - 1) {
      session.index++;
      renderQuestion();
    } else {
      renderResult();
    }
  });

  document.getElementById("exit-quiz").addEventListener("click", () => {
    if (confirm("确定退出本轮练习吗？已完成的答题记录会保留。")) showView("home");
  });

  function renderResult() {
    const total = session.correct + session.wrong;
    const percent = total ? Math.round(session.correct / total * 100) : 0;
    document.getElementById("result-percent").textContent = `${percent}%`;
    document.getElementById("result-title").textContent = percent >= 90 ? "状态很稳，继续保持" : percent >= 70 ? "基础不错，再补几个缺口" : "别急，错题就是复习地图";
    document.getElementById("result-copy").textContent = session.wrong ? `本轮有 ${session.wrong} 道题进入待巩固列表，建议趁热再练一次。` : "本轮没有新增错题，漂亮！";
    document.getElementById("result-correct").textContent = session.correct;
    document.getElementById("result-wrong").textContent = session.wrong;
    document.getElementById("result-total").textContent = total;
    document.getElementById("retry-wrong").disabled = !session.wrongItems.length;
    showView("result");
  }

  document.getElementById("retry-wrong").addEventListener("click", () => startSession(shuffle([...session.wrongItems]), "本轮错题"));

  function activeMistakeQuestions() {
    return questions.filter(q => state.records[q.id]?.activeMistake);
  }

  document.getElementById("start-mistakes").addEventListener("click", () => startSession(shuffle(activeMistakeQuestions()), "错题练习"));

  function renderMistakes() {
    const items = activeMistakeQuestions();
    document.getElementById("start-mistakes").disabled = !items.length;
    const byChapter = new Map();
    items.forEach(q => byChapter.set(q.chapterTitle, (byChapter.get(q.chapterTitle) || 0) + 1));
    document.getElementById("mistake-summary").innerHTML = items.length
      ? [...byChapter.entries()].map(([name, count]) => `<span class="summary-pill">${escapeHtml(name)} · ${count} 题</span>`).join("")
      : "";
    document.getElementById("mistake-list").innerHTML = items.length
      ? items.sort((a, b) => (state.records[b.id].wrong - state.records[a.id].wrong)).map(q => {
          const record = state.records[q.id];
          return `<article class="mistake-item"><div><small>${escapeHtml(q.chapterTitle)} · ${typeLabels[q.type]}</small><p>${escapeHtml(q.question)}</p></div><small>错 ${record.wrong} 次<br>巩固 ${record.recoveryStreak}/2</small></article>`;
        }).join("")
      : `<div class="empty-state"><h2>错题本还是空的</h2><p>先去刷一轮题，错题会自动收进这里。</p></div>`;
  }

  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
  }

  renderSetup();
  renderDashboard();
})();
