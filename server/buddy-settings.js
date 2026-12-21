'use strict';
/* The settings of Twine Buddy. OPTIONS is the only definition of what can be set: the menu in Twine is built from it
   and the initial prompt describes the same interface to the chat. The chosen values belong to the board (kept in
   <board>.buddy.json), travel with every copied board and come back with Buddy's answer.

   rev counts the changes made here. An answer carries the rev it was made for, so an old answer never replaces
   something that was set in Twine since. */
const OPTIONS = {
  levels: [
    { icon: 'zap', name: 'Korrektur' },
    { icon: 'blocks', name: 'Struktur' },
    { icon: 'sparkles', name: 'Semantik' },
    { icon: 'brain-circuit', name: 'Kontext' },
    { icon: 'brain', name: 'Reflexion' }
  ],
  areas: [
    {
      id: 'editing', icon: 'pencil', name: 'Bearbeitung',
      strength: 'Intensität: Umfang und Selektivität zulässiger Bearbeitungen. Niemals den Aussageinhalt verändern.',
      functions: [
        { id: 'correction', level: 1, icon: 'spell-check', name: 'Textkorrektur', hint: 'Transkriptionsfehler korrigieren' },
        { id: 'titles', level: 2, icon: 'heading', name: 'Titel', hint: 'Prägnante Beitragstitel erstellen' },
        { id: 'roles', level: 2, icon: 'tags', name: 'Klassifizierung', hint: 'Gesprächsfunktionen zuordnen' }
      ]
    },
    {
      id: 'annotation', icon: 'highlighter', name: 'Annotation',
      strength: 'Dichte: Anzahl und Selektivität ergänzender Annotationen.',
      functions: [
        { id: 'uncertain', level: 1, icon: 'scan-text', name: 'Unsicherheiten', hint: 'Unklare Textstellen kennzeichnen' },
        { id: 'key-moments', level: 3, icon: 'star', name: 'Schlüsselmomente', hint: 'Bedeutsame Aussagen hervorheben' },
        { id: 'answers', level: 3, icon: 'link', name: 'Frage & Antwort', hint: 'Passende Beiträge verknüpfen' },
        { id: 'connections', level: 4, icon: 'network', name: 'Zusammenhänge', hint: 'Übergreifende Beziehungen erkennen' },
        { id: 'sections', level: 4, icon: 'layers', name: 'Abschnitte', hint: 'Thematische Gesprächsphasen markieren' }
      ]
    },
    {
      id: 'analysis', icon: 'brain', name: 'Analyse', level: 5,
      strength: 'Analysetiefe: Ausführlichkeit und Differenziertheit der Erkenntnisse.',
      functions: [
        { id: 'misunderstandings', level: 5, icon: 'message-circle-question', name: 'Missverständnisse', hint: 'Unterschiedliche Interpretationen erkennen' },
        { id: 'open-points', level: 5, icon: 'circle-help', name: 'Offene Anliegen', hint: 'Ungeklärte Fragen und Bedürfnisse identifizieren' },
        { id: 'perspectives', level: 5, icon: 'eye', name: 'Perspektiven', hint: 'Sichtweisen der Beteiligten herausarbeiten' },
        { id: 'good-moments', level: 5, icon: 'handshake', name: 'Gelungene Kommunikation', hint: 'Konstruktive Gesprächsmomente hervorheben' },
        { id: 'contradictions', level: 5, icon: 'git-compare', name: 'Widersprüche', hint: 'Inkonsistenzen und Spannungen untersuchen' },
        { id: 'dynamics', level: 5, icon: 'activity', name: 'Gesprächsdynamik', hint: 'Wiederkehrende Interaktionsmuster erkennen' },
        { id: 'rephrasing', level: 5, icon: 'message-square', name: 'Alternative Formulierungen', hint: 'Verständlichere Aussagen vorschlagen' },
        { id: 'solutions', level: 5, icon: 'lightbulb', name: 'Lösungsansätze', hint: 'Gemeinsame Handlungsmöglichkeiten entwickeln' }
      ]
    }
  ],
  strengths: ['Aus', 'Gering', 'Mittel', 'Hoch'],
  scopes: [
    { id: 'new', icon: 'sparkles', name: 'Neue Beiträge' },
    { id: 'board', icon: 'layers', name: 'Gesamtes Board' },
    { id: 'section', icon: 'scan', name: 'Abschnitt' }
  ],
  outputs: [
    { id: 'board', icon: 'layout-dashboard', name: 'Board' },
    { id: 'chat', icon: 'messages-square', name: 'Chat' },
    { id: 'both', icon: 'combine', name: 'Board und Chat' }
  ]
};
const MAX_TEXT = 4000;
const DEFAULTS = {
  rev: 0,
  level: 4,
  editing: { strength: 1, on: ['correction', 'roles'] },
  annotation: { strength: 1, on: ['uncertain', 'key-moments', 'answers', 'connections', 'sections'] },
  analysis: { strength: 0, on: ['misunderstandings', 'open-points', 'perspectives', 'good-moments'] },
  scope: 'section',
  output: 'both',
  text: ''
};

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Whatever a browser or a chat sends: known values replace those of `base`, everything else is left out.
function cleanSettings(raw, base = DEFAULTS) {
  const from = isObj(raw) ? raw : {}, out = { rev: base.rev };
  out.level = within(from.level, 1, OPTIONS.levels.length) ? from.level : base.level;
  for (const { id, functions } of OPTIONS.areas) {
    const area = isObj(from[id]) ? from[id] : {};
    out[id] = {
      strength: within(area.strength, 0, 3) ? area.strength : base[id].strength,
      on: Array.isArray(area.on) ? functions.map(f => f.id).filter(f => area.on.includes(f)) : [...base[id].on]
    };
  }
  out.scope = OPTIONS.scopes.some(s => s.id === from.scope) ? from.scope : base.scope;
  out.output = OPTIONS.outputs.some(s => s.id === from.output) ? from.output : base.output;
  out.text = typeof from.text === 'string' ? from.text.trim().slice(0, MAX_TEXT) : base.text;
  return out;
}

/* The initial prompt with the interface described from OPTIONS and starting with the given settings.
   Placeholders in buddy-prompt.md: {{levels}} {{areas}} {{scopes}} {{outputs}} {{ids}} {{start}} {{settings}} */
function fillPrompt(template, settings) {
  const choices = list => list.map(o => `- \`${o.icon}\`: ${o.name} (\`"${o.id}"\`)`).join('\n');
  const names = (area, ids) => area.functions.filter(f => ids.includes(f.id)).map(f => f.name).join(', ') || 'keine';
  const named = (list, id) => list.find(o => o.id === id).name;
  const parts = {
    levels: OPTIONS.levels.map((l, i) => `${i + 1}. \`${l.icon}\` – ${l.name}`).join('\n'),
    areas: OPTIONS.areas.map(a => `### ${a.name} (\`${a.icon}\`)\n\n` +
      (a.level ? `Gesamter Bereich erst bei Level ${a.level} sichtbar.\n\n` : '') +
      a.functions.map(f => `- ${a.level ? '' : `L${f.level} · `}\`${f.icon}\` · ${f.name} – ${f.hint}`).join('\n') +
      `\n\n${a.strength}`).join('\n\n'),
    scopes: choices(OPTIONS.scopes),
    outputs: choices(OPTIONS.outputs),
    ids: OPTIONS.areas.map(a => `- \`${a.id}\` (${a.name}): ${a.functions.map(f => `\`${f.id}\` ${f.name}`).join(', ')}`).join('\n'),
    start: [`KI-Level: ${settings.level}`,
      ...OPTIONS.areas.map(a => `${a.name}: ${OPTIONS.strengths[settings[a.id].strength].toLowerCase()}, ausgewählt: ${names(a, settings[a.id].on)}`),
      `Umfang: ${named(OPTIONS.scopes, settings.scope)}`,
      `Ausgabe: ${named(OPTIONS.outputs, settings.output)}`,
      settings.text ? `Individueller Auftrag: ${JSON.stringify(settings.text)}` : 'Individueller Auftrag: leer'
    ].map(line => '- ' + line).join('\n'),
    settings: JSON.stringify(settings)
  };
  return template.replace(/\{\{(\w+)\}\}/g, (all, key) => parts[key] ?? all);
}

module.exports = { OPTIONS, DEFAULTS, cleanSettings, fillPrompt };
