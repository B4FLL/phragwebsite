// "Not sure which kind?" checklist: five questions about the traits on the Identify page, and a
// hint (leans invasive, leans native, or can't tell) from the answers. Used on the Identify page and
// in the map's report form, where "Use this answer" fills in "What do you think it is?".
// It is only a hint: the Identify page says stem color and leaf sheaths are the easiest clues but not
// perfect, so those two count double and everything else counts once.
//
// window.phragIdHelper.mount(container, { onUse(guess, summary) }) builds it inside container.
// summary is a short line of the answers given, e.g. for the expert reading the report.
(function () {
  const QUESTIONS = [
    { key: "stem", weight: 2, text: "What are the stems like?", short: "stems",
      invasive: "Tan or straw-colored, dull and rough with ridges", native: "Smooth and shiny, often reddish-brown near the base" },
    { key: "sheath", weight: 2, text: "Do old leaf sheaths stay on the stems?", short: "leaf sheaths",
      invasive: "Yes, they stay stuck on, even in winter", native: "No, they fall off and leave bare stems" },
    { key: "stand", weight: 1, text: "What does the patch look like?", short: "patch",
      invasive: "Dense, with almost no other plants mixed in", native: "Smaller and looser, mixed with other wetland plants" },
    { key: "height", weight: 1, text: "How tall is it?", short: "height",
      invasive: "Very tall, up to about 4–5 m (13–16 ft)", native: "Shorter, around 2–3 m (6–10 ft)" },
    { key: "seed", weight: 1, text: "What are the seed heads like?", short: "seed heads",
      invasive: "Full and dense, gray to purplish", native: "Sparse" },
  ];
  let count = 0;

  function mount(container, { onUse } = {}) {
    const id = "idh" + (++count);
    const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const box = h("div", { className: "id-helper" });
    for (const q of QUESTIONS) {
      const fs = h("fieldset", { className: "idh-q" }, h("legend", { textContent: q.text }));
      for (const [value, label] of [["invasive", q.invasive], ["native", q.native], ["unknown", "Can't tell or didn't look"]]) {
        const input = h("input", { type: "radio", name: `${id}-${q.key}`, value });
        if (value === "unknown") input.checked = input.defaultChecked = true; // also what a form reset returns to
        fs.append(h("label", {}, input, " " + label));
      }
      box.append(fs);
    }
    const result = h("p", { className: "idh-result", role: "status" });
    const use = h("button", { type: "button", className: "button small-btn idh-use", textContent: "Use this answer", hidden: true });
    box.append(result);
    if (onUse) box.append(use);
    box.append(h("p", { className: "small idh-note", textContent: "This is a hint, not an identification. The two kinds look alike, and only an expert (sometimes a DNA test) can be sure. Experts check every report." }));
    container.append(box);

    let current = { guess: "unsure", summary: "" };
    function update() {
      let inv = 0, nat = 0, answered = 0;
      const said = [];
      for (const q of QUESTIONS) {
        const v = box.querySelector(`input[name="${id}-${q.key}"]:checked`).value;
        if (v === "unknown") continue;
        answered++;
        if (v === "invasive") inv += q.weight; else nat += q.weight;
        said.push(`${q.short} ${v === "invasive" ? "like invasive" : "like native"}`);
      }
      let guess = "unsure", text;
      if (!answered) text = "Answer what you can see. Even one or two answers help.";
      else if (inv >= nat + 2) { guess = "invasive"; text = `Leans invasive (${inv} points to ${nat}).`; }
      else if (nat >= inv + 2) { guess = "native"; text = `Leans native (${nat} points to ${inv}).`; }
      else text = `Can't tell from these answers (${inv} points invasive, ${nat} native). Choose "Not sure" and an expert will check.`;
      result.textContent = text;
      result.dataset.guess = guess;
      current = { guess, summary: said.length ? "Checklist: " + said.join("; ") + "." : "" };
      use.hidden = !answered;
      use.textContent = guess === "unsure" ? "Use “Not sure”" : `Use “${guess === "invasive" ? "Invasive" : "Native"}”`;
    }
    box.addEventListener("change", update);
    use.addEventListener("click", () => onUse && onUse(current.guess, current.summary));
    update();
    return { reset() { box.querySelectorAll('input[value="unknown"]').forEach((i) => (i.checked = true)); update(); } };
  }

  window.phragIdHelper = { mount, QUESTIONS };
})();
