// 18b (docs/plans/18b-buddy-orb-ux.md): the page the orb is on. Pure types;
// task O fills in the resolver (orbPageOf) next to them.

export type OrbPageKind =
  | "grammar-map" // Grammar.md: the grammar map and 我的目標
  | "grammar-topic" // a grammar topic page under Grammar/
  | "word" // a word page under the words folder
  | "entry" // any other entry file (Card, Galaxy, Usage, Eureka, DNA, practice hub, polysemy)
  | "view" // the plugin's own views (word galaxy, word sidebar)
  | "note"; // any other note in the vocab-list folder

export interface OrbPage {
  // Stable per page: the note path, or `view:<viewType>`. Stored as
  // TurnContext.page; the orb shows only today's turns with the same key.
  key: string;
  kind: OrbPageKind;
  // Short, for the popover header (「Grammar」「went」「現在完成式」).
  label: string;
  // Descriptive, for the prompt's 〔你現在在〕 (TurnContext.place).
  place: string;
}
