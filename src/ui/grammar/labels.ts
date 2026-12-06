import { t, type I18nKey } from "../../core/i18n";
import type { ErrorTag } from "../../core/model/grammar";

// Grammar error-tag names, read through i18n by every screen (wave 15
// integration). The 基礎／中級／進階 names are gone from the UI (規劃書 17):
// topics are labelled with their 能力路線 (core/grammar/routes.ts) instead.

// One of the 26 error tags, e.g. "tense-choice" → 時態選擇 / Tense choice.
export function errorTagLabel(tag: ErrorTag): string {
  return t(`grammar.errorTag.${tag}` as I18nKey);
}
