// Age-tuned maths question generator with per-fact mastery.
// Missed facts are remembered per profile and re-asked more often.
const MathGen = (() => {
  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = arr => arr[ri(0, arr.length - 1)];

  // ---- question builders per age band ----
  function build(age) {
    if (age <= 5) {
      return pick([
        () => { const n = ri(3, 9); return q(`${'🍎'.repeat(n)}  How many apples?`, n); },
        () => { const a = ri(1, 5), b = ri(1, 5); return q(`${a} + ${b} = ?`, a + b); },
        () => { const n = ri(2, 9); return q(`What comes after ${n}?`, n + 1); },
      ])();
    }
    if (age === 6) {
      return pick([
        () => { const a = ri(2, 10), b = ri(2, 10); return q(`${a} + ${b} = ?`, a + b); },
        () => { const a = ri(5, 18), b = ri(1, a - 1); return q(`${a} − ${b} = ?`, a - b); },
        () => { const n = ri(1, 9); return q(`${n} + ${n} = ?`, n + n); },
      ])();
    }
    if (age === 7) {
      return pick([
        () => { const a = ri(10, 60), b = ri(5, 35); return q(`${a} + ${b} = ?`, a + b); },
        () => { const a = ri(20, 90), b = ri(5, a - 5); return q(`${a} − ${b} = ?`, a - b); },
        () => { const t = pick([2, 5, 10]), n = ri(2, 9); return q(`${n} × ${t} = ?`, n * t); },
      ])();
    }
    if (age === 8) {
      return pick([
        () => { const a = ri(2, 10), b = ri(2, 10); return q(`${a} × ${b} = ?`, a * b); },
        () => { const b = ri(2, 9), ans = ri(2, 9); return q(`${b * ans} ÷ ${b} = ?`, ans); },
        () => { const a = ri(25, 99), b = ri(11, a - 10); return q(`${a} − ${b} = ?`, a - b); },
      ])();
    }
    if (age === 9) {
      return pick([
        () => { const a = ri(3, 12), b = ri(3, 12); return q(`${a} × ${b} = ?`, a * b); },
        () => { const b = ri(3, 12), ans = ri(3, 12); return q(`${b * ans} ÷ ${b} = ?`, ans); },
        () => { const a = ri(12, 49), b = ri(3, 9); return q(`${a} × ${b} = ?`, a * b); },
      ])();
    }
    // age 10+
    return pick([
      () => { const a = ri(4, 12), b = ri(4, 12); return q(`${a} × ${b} = ?`, a * b); },
      () => { const b = ri(4, 12), ans = ri(4, 12); return q(`${b * ans} ÷ ${b} = ?`, ans); },
      () => { const a = ri(3, 12), ans = ri(3, 12); return q(`${a} × ? = ${a * ans}`, ans); },
      () => { const a = ri(13, 89), b = ri(3, 9); return q(`${a} × ${b} = ?`, a * b); },
    ])();
  }

  function q(text, answer) { return { text, answer }; }

  // 4 answer choices: the right one + 3 close-but-wrong ones
  function choices(ans) {
    const set = new Set([ans]);
    const tweaks = [1, -1, 2, -2, 10, -10, ans > 4 ? Math.floor(ans / 2) : 3, ans + ri(3, 6) - ans];
    let guard = 0;
    while (set.size < 4 && guard++ < 40) {
      let v = ans + pick(tweaks);
      if (v < 0 || set.has(v)) v = ans + ri(1, 12);
      if (v >= 0) set.add(v);
    }
    const arr = [...set];
    for (let i = arr.length - 1; i > 0; i--) { const j = ri(0, i); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }

  // ---- mastery: remember missed facts per profile ----
  let missed = {};   // text -> times missed
  let session = { asked: 0, correct: 0, missedTexts: [] };
  let storeKey = null;

  function load(profileId) {
    storeKey = 'mathminers_missed_' + profileId;
    try { missed = JSON.parse(localStorage.getItem(storeKey)) || {}; } catch (e) { missed = {}; }
    session = { asked: 0, correct: 0, missedTexts: [] };
  }
  function save() {
    if (storeKey) try { localStorage.setItem(storeKey, JSON.stringify(missed)); } catch (e) {}
  }

  function next(age) {
    // ~30% of the time, re-ask something previously missed
    const keys = Object.keys(missed);
    let quest;
    if (keys.length && Math.random() < 0.3) {
      const text = pick(keys);
      const ans = missed[text].a;
      quest = { text, answer: ans, retry: true };
    } else {
      quest = build(age);
    }
    quest.options = choices(quest.answer);
    return quest;
  }

  function record(quest, ok) {
    session.asked++;
    if (ok) {
      session.correct++;
      if (missed[quest.text]) {
        missed[quest.text].n--;
        if (missed[quest.text].n <= 0) delete missed[quest.text];
      }
    } else {
      missed[quest.text] = { n: (missed[quest.text] ? missed[quest.text].n : 0) + 2, a: quest.answer };
      if (session.missedTexts.length < 8 && !session.missedTexts.includes(quest.text)) {
        session.missedTexts.push(quest.text);
      }
    }
    save();
  }

  function report() { return { ...session }; }
  function resetSession() { session = { asked: 0, correct: 0, missedTexts: [] }; }

  return { load, next, record, report, resetSession };
})();
