import {
  debounce,
  MarkdownPostProcessorContext,
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  TAbstractFile,
  TFile,
  TFolder,
  WorkspaceLeaf,
} from "obsidian";
import type { VocabData, VocabEntry, VocabSource } from "./src/core/model/entry";
import type { WordContext } from "./src/core/model/word-context";
import { buildWordRe, escapeRe } from "./src/core/text/wordRe";
import { replaceOutsideCode, wrapOutsideCode } from "./src/core/text/outsideCode";
import { extractSentence } from "./src/core/text/sentence";
import { findSourceLine } from "./src/core/text/sourceLine";
import { ObsidianHttp } from "./src/platform/ObsidianHttp";
import { ObsidianStorage } from "./src/platform/ObsidianStorage";
import { DictionaryService } from "./src/services/dictionary/DictionaryService";
import { VocabStore } from "./src/core/store/VocabStore";
import { loadMigrated } from "./src/core/migrations/loadMigrated";
import { cleanupTombstones } from "./src/core/store/cleanupTombstones";
import { merge } from "./src/core/store/merge";
import { updateSourcePaths } from "./src/core/store/updateSourcePaths";
import { nowStamp } from "./src/core/nowStamp";
import { VocabSidebarView, VOCAB_VIEW_TYPE } from "./src/ui/sidebar/VocabSidebarView";
import { computeNoteScope } from "./src/ui/sidebar/noteScope";
import { GalaxyView, GALAXY_VIEW_TYPE } from "./src/ui/galaxy/GalaxyView";
import { installGalaxyOpen } from "./src/ui/galaxy/galaxyOpen";
import { registerBlocks } from "./src/ui/blocks/registry";
import { SrsService } from "./src/services/srs/SrsService";
import { resolveLocale, setLocale, t } from "./src/core/i18n";
import { createWordLocator, type WordLocator } from "./src/ui/reading/locateWord";
import { createReturnNav, type ReturnNav } from "./src/ui/reading/returnNav";
import { obsidianLanguage } from "./src/platform/obsidianLanguage";
import { createAiPorts } from "./src/platform/aiPorts";
import { createAiService } from "./src/services/ai/createAiService";
import type { AiService } from "./src/services/ai/AiService";
import { VocabSettingsTab } from "./src/ui/settings/SettingsTab";
import { SETTINGS_SECTIONS } from "./src/ui/settings/sections";
import { ObsidianNotes } from "./src/platform/ObsidianNotes";
import { ThreadService } from "./src/services/threads/ThreadService";
import { LearnStore } from "./src/services/learn/LearnStore";
import { GrammarStore } from "./src/services/grammar/GrammarStore";
import { LearnerStore } from "./src/services/learner/LearnerStore";
import { GlossService } from "./src/services/learner/GlossService";
import { GrammarNoteService } from "./src/services/grammar/GrammarNoteService";
import { openGoalModal, type GoalModalDeps } from "./src/ui/goals/GoalModal";
import { routeOf, routeTopicIds } from "./src/core/grammar/routes";
import { GoalService, type AddGoalWord } from "./src/services/goals/GoalService";
import { GoalWriteService } from "./src/services/goals/GoalWriteService";
import { goalLane, vocabSkills } from "./src/core/goals/model";
import { setVocabGoalSource } from "./src/ui/blocks/practice/vocabFilterModel";
import type { GoalProviders } from "./src/core/goals/providers";
import { grammarGoalProvider } from "./src/core/grammar/goalProvider";
import { vocabGoalProvider, wordStageStateOf } from "./src/core/vocab/goalProvider";
import { senseStageState } from "./src/core/poly/goalProvider";
import type { StageProviders } from "./src/core/goals/stages";
import { StageWordFeeder } from "./src/services/goals/StageWordFeeder";
import { answerPace, paceLines } from "./src/core/learner/answerPace";
import { dueTopics, topicStatuses } from "./src/core/grammar/progress";
import { catalogPromptList, GRAMMAR_TOPICS, topicById } from "./src/core/grammar/catalog";
import { NoteGlossCache } from "./src/ui/word/noteGlossCache";
import { NoteReviewPanels } from "./src/ui/reading/NoteReviewPanel";
import { SentencesHub } from "./src/ui/reading/sentencesMiniBar";
import { StoryCloze } from "./src/ui/reading/StoryCloze";
import { glossOf, type NoteGloss } from "./src/core/learner/gloss";
import { ReadingTracker } from "./src/services/learner/ReadingTracker";
import { pluginNoteKind } from "./src/ui/reading/pluginNote";
import type { Track } from "./src/core/model/learner";
import { TAB_EVENT as PRACTICE_TAB_EVENT, TAB_KEY as PRACTICE_TAB_KEY } from "./src/ui/blocks/practice/practiceModel";
import { GrammarPages } from "./src/services/grammar/GrammarPages";
import { QuestionService } from "./src/services/grammar/QuestionService";
import { VisualService } from "./src/services/grammar/VisualService";
import { ScenarioService } from "./src/services/practice/ScenarioService";
import { LearnerModel } from "./src/services/learner/LearnerModel";
import { setProfileDeps } from "./src/services/ai/context/profile";
import { Rating } from "./src/core/model/srs";
import { knownWordList } from "./src/services/ai/context/triviaContext";
import { createDnaFocus } from "./src/ui/dna/dnaModel";
import { PageContextHub } from "./src/ui/page/pageContext";
import { DiaryService } from "./src/services/diary/DiaryService";
import { resolveDiarySettings, resolveReportSettings } from "./src/core/model/settings";
import { ReportService } from "./src/services/report/ReportService";
import { previousWeek } from "./src/core/learner/period";
import { buddyContext } from "./src/core/learner/buddyContext";
import { appendMemory } from "./src/core/learner/buddyDigest";
import { cardsOfStage } from "./src/core/buddy/cards";
import { CardService } from "./src/services/buddy/CardService";
import { GoalAdjust } from "./src/services/goals/GoalAdjust";
import { buildStageView } from "./src/ui/goals/stageView";
import { findWordSource } from "./src/services/threads/wordInput";
import { attachWordSources, collectShareItems, type WordSourceText } from "./src/core/learner/sharePick";
import { recentDiscussions } from "./src/core/learner/recentDiscussions";
import { EmojiService } from "./src/services/learn/EmojiService";
import { FamilyService } from "./src/services/learn/FamilyService";
import { VerbUsageService } from "./src/services/learn/VerbUsageService";
import { TriviaService } from "./src/services/learn/TriviaService";
import { MorphemeService } from "./src/services/learn/MorphemeService";
import { SelectionTracker } from "./src/ui/chat/SelectionTracker";
import { BuddyWiring } from "./src/ui/buddy/buddyWiring";
import { BuddyOrb } from "./src/ui/buddy/BuddyOrb";
import { setBuddyPageHooks } from "./src/ui/buddy/pageHooks";
import { ObsidianWordlists, inFolder } from "./src/platform/ObsidianWordlists";
import { WordlistService } from "./src/services/wordlists/WordlistService";
import { resolveWordlistSettings, tagColor, tagEnabled, type WordlistSettings } from "./src/core/model/wordlists";
import { EXAM_WORD_CLS, highlightExamWords } from "./src/ui/reading/examHighlight";
import { VOCAB_AUTO_CLS, VocabHighlighter } from "./src/ui/reading/vocabHighlight";
import { NoteImports } from "./src/services/wordlists/NoteImports";
import { EntryWordIndex } from "./src/services/wordlists/EntryWordIndex";
import { mergeLevel, planImport } from "./src/core/wordlists/importPlan";
import { AutoLike } from "./src/services/like/AutoLike";
import { likeBackfillDecider } from "./src/services/like/backfill";
import { tagLabel } from "./src/core/wordlists/parse";
import type { ScanResult } from "./src/core/wordlists/scan";
import { nowIso } from "./src/core/nowIso";
import { entriesMissingDefinition, entriesNeedingRefresh } from "./src/core/store/needsEnrich";
import { refreshStaleDictionary } from "./src/services/dictionary/refresh";
import { ObsidianVault } from "./src/platform/ObsidianVault";
import { ExportService } from "./src/services/export/ExportService";
import { createExportData } from "./src/services/export/exportData";
import { EntryFilesService } from "./src/services/files/EntryFilesService";
import { SeedRecord } from "./src/services/files/SeedRecord";
import { LIST_FILE_LEGACY_NAME, LIST_FILE_NAME, planEntryRenames, type EntryFileId } from "./src/services/files/entryFiles";
import type { WordHeaderHost } from "./src/ui/blocks/wordHeader";
import type { WordLinkHost } from "./src/ui/blocks/learnUi";
import { openWordReview } from "./src/ui/blocks/wordReview";
import { createWordPageDecorator } from "./src/ui/reading/WordPageDecorator";
import { PluginNoteChrome } from "./src/ui/reading/PluginNoteChrome";
import { installOpenInPreview } from "./src/ui/reading/openInPreview";
import { ParagraphAnchorService, type SectionRef } from "./src/services/anchors/ParagraphAnchorService";
import { ParagraphIndex } from "./src/services/anchors/ParagraphIndex";
import { ParagraphBadges } from "./src/ui/reading/ParagraphBadges";
import { resolveAnchorSettings } from "./src/ui/sidebar/anchorSettings";
import { grammarSightings } from "./src/core/grammar/sightings";
import { resolveGrammarSettings, resolveUiPrefs } from "./src/core/model/settings";
import { currentFormFactor } from "./src/ui/mobile/platform";
import { wordSurface } from "./src/ui/mobile/formFactor";
import { planTap, tapActionFor } from "./src/ui/mobile/tapAction";
import { WordSheet } from "./src/ui/mobile/WordSheet";
import { WordSurfaces } from "./src/ui/mobile/WordSurfaces";
import { quickSave } from "./src/ui/mobile/quickSave";
import { actionNotice } from "./src/ui/mobile/actionNotice";
import { dictionaryErrorKind } from "./src/services/dictionary/errors";
import { lostParts, restoreArticle, type RestoreAnchor } from "./src/services/anchors/restoreArticle";
import { LivePreviewHint } from "./src/ui/mobile/livePreviewHint";
import { sharedSpeaker, type Speaker } from "./src/ui/mobile/speech";
import { configurePronouncer, disposePronouncer } from "./src/ui/kit/pronounce";
import { flushUndoables } from "./src/ui/kit/undoable";
import { ObsidianDeviceState } from "./src/platform/ObsidianDevice";
import { BackupService } from "./src/services/backup/BackupService";
import type { RestoreChanges } from "./src/core/ports";
import { EntryLinkageService } from "./src/services/learn/EntryLinkageService";
import { DeleteEntryModal, type DeleteEntryResult } from "./src/ui/word/DeleteEntryModal";

// ─── Constants ────────────────────────────────────────────────────────────────

// Lives inside its own folder so related notes (per-exam lists, planning
// docs, etc.) can sit alongside it instead of cluttering the vault root.
const VOCAB_FOLDER = "vocab-list";
const VOCAB_FILE = `${VOCAB_FOLDER}/${LIST_FILE_NAME}.md`;
// The name before the 1010 rename (第十二波 A).
const VOCAB_FILE_OLD = `${VOCAB_FOLDER}/${LIST_FILE_LEGACY_NAME}.md`;
const VOCAB_FILE_LEGACY = "vocab-list.md";

// Gap between background dictionary lookups for auto-imported words, so a
// note with a hundred exam words doesn't fire a hundred requests at once.
const ENRICH_GAP_MS = 400;
// Wait after startup before retrying words with no definition, so the
// fetches don't compete with Obsidian loading the workspace.
const RESUME_ENRICH_DELAY_MS = 5000;
// retryUnreachable(): at most this often.
const NETWORK_RETRY_GAP_MS = 2 * 60_000;
// Word DNA (規劃書 09 §2 決定 5, A8): give the workspace a moment to settle
// before the background auto-拆字 batch starts spending its daily budget.
const DNA_AUTO_START_DELAY_MS = 10_000;
// Device-local (not synced) — how many of today's auto-拆字 batches have
// run so far, so a device doesn't blow through the daily cap across
// restarts. Plain window.localStorage (not ObsidianDeviceState): the count
// resetting on a device swap is harmless.
const DNA_BUDGET_KEY = "vt:dna-budget";

function loadDnaBudget(): { day: string; used: number } {
  try {
    const raw = window.localStorage.getItem(DNA_BUDGET_KEY);
    if (!raw) return { day: "", used: 0 };
    const v = JSON.parse(raw) as { day?: unknown; used?: unknown };
    return { day: typeof v.day === "string" ? v.day : "", used: typeof v.used === "number" ? v.used : 0 };
  } catch {
    return { day: "", used: 0 };
  }
}

function saveDnaBudget(v: { day: string; used: number }): void {
  try {
    window.localStorage.setItem(DNA_BUDGET_KEY, JSON.stringify(v));
  } catch {
    // storage unavailable (private mode etc.) — today's count just isn't remembered
  }
}

// ─── Plugin ───────────────────────────────────────────────────────────────────

// The plugin is the host of every vocab-* block (src/ui/blocks/registry.ts):
// vocab-word's WordHeaderHost, the M7 blocks' WordLinkHost.
// A full reading-view re-render lands somewhere else, so put the reader back
// (1030; 規劃書 19 §1.5 「同一個位置，不跳走」). getScroll() / applyScroll()
// around a re-render came back 100–550 px off on the device, so: the pixel
// offset first, then line up a section that was on screen (heights above may
// have changed). A story's figures load after the re-render: `settleMs` keeps
// at it while they settle, and stops as soon as the reader scrolls.
const KEEP_PLACE_MS = 1200;
function rerenderKeepingScroll(view: MarkdownView, settleMs = KEEP_PLACE_MS): void {
  const preview = view.previewMode;
  const scroller = preview.containerEl.querySelector<HTMLElement>(".markdown-preview-view") ?? preview.containerEl;
  const sections = () =>
    Array.from(scroller.querySelectorAll<HTMLElement>(".markdown-preview-sizer > div[class*='el-']")).map((el) => ({
      text: el.textContent ?? "",
      top: el.getBoundingClientRect().top,
      bottom: el.getBoundingClientRect().bottom,
    }));
  const top = scroller.scrollTop;
  const box = scroller.getBoundingClientRect();
  const anchors = sections().filter((s) => s.text.trim() && s.bottom > box.top && s.top < box.bottom);
  let stopped = false;
  const stop = () => {
    stopped = true;
    for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) scroller.removeEventListener(ev, stop);
  };
  preview.rerender(true);
  for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) scroller.addEventListener(ev, stop, { passive: true });
  const until = Date.now() + settleMs;
  const tick = () => {
    if (stopped) return;
    const now = sections();
    let off = top - scroller.scrollTop;
    // An anchor whose own text changed (a new blank) isn't found: next one.
    for (const a of anchors) {
      const same = now.filter((s) => s.text === a.text);
      if (same.length !== 1) continue;
      off = same[0].top - a.top;
      break;
    }
    if (Math.abs(off) > 1) scroller.scrollTop += off;
    if (Date.now() < until) requestAnimationFrame(tick);
    else stop();
  };
  requestAnimationFrame(tick);
}

export default class VocabTrackerPlugin extends Plugin implements WordHeaderHost, WordLinkHost {
  vocabData: VocabData = { entries: [] };
  store!: VocabStore;
  dictionary!: DictionaryService;
  storage!: ObsidianStorage;
  srs!: SrsService;
  ai!: AiService;
  notes!: ObsidianNotes;
  threads!: ThreadService;
  // Per-device state (not synced), e.g. the day the 「再一則滿十則」 hint showed.
  device!: ObsidianDeviceState;
  buddyWiring!: BuddyWiring;
  // 規劃書 18 P3: 知識點卡 and 跟 Buddy 改目標.
  cardService!: CardService;
  goalAdjust!: GoalAdjust;
  learn!: LearnStore;
  // 文法學習 (Wave 15): progress/questions store, topic pages, AI question maker.
  grammar!: GrammarStore;
  // Wave 16 F: learning events, 待答池, 錯題區 (規劃書 12 §1).
  learner!: LearnerStore;
  // 1030 #3 語境意思.
  glosses!: GlossService;
  noteGlosses!: NoteGlossCache;
  // 1030 #4: the scenario service of one note's 「複習這篇筆記」 (its own pool lane).
  noteScenario!: (path: string) => ScenarioService;
  noteReviewPanels!: NoteReviewPanels;
  sentences!: SentencesHub;
  storyCloze!: StoryCloze;
  reading!: ReadingTracker;
  grammarPages!: GrammarPages;
  grammarQuestions!: QuestionService;
  grammarVisuals!: VisualService;
  scenario!: ScenarioService;
  learnerModel!: LearnerModel;
  grammarNote!: GrammarNoteService;
  goals!: GoalService;
  // 規劃書 17 M3: 寫寫看.
  goalWrite!: GoalWriteService;
  // 規劃書 17 M2: each goal's 「練還缺的」 has its own grammar pool lane.
  goalQuestions!: (goalId: string) => QuestionService;
  families!: FamilyService;
  emoji!: EmojiService;
  // 第十九波 D2b (1016 #9–#13): daily diary.
  diary!: DiaryService;
  // 第二十波 (規劃書 15): weekly learning report.
  report!: ReportService;
  // A morpheme picked on a word page, for the vocab-dna block (09 §7.1).
  readonly dnaFocus = createDnaFocus();
  // 字族樹／Word DNA 頁面 ↔ 側欄「本篇」（規劃書 10 §2.1）.
  readonly pageContext = new PageContextHub();
  verbs!: VerbUsageService;
  trivia!: TriviaService;
  morphemes!: MorphemeService;
  selection!: SelectionTracker;
  wordlists!: WordlistService;
  noteImports!: NoteImports;
  examWordIndex!: EntryWordIndex;
  autoLike!: AutoLike;
  locator!: WordLocator;
  returnNav!: ReturnNav;
  vault!: ObsidianVault;
  exporter!: ExportService;
  files!: EntryFilesService;
  // Keeps families / saved trivia / saved verb usages in step with a word
  // deleted, renamed or just learned (規劃書 06 §4.1, W6).
  linkage!: EntryLinkageService;
  anchors!: ParagraphAnchorService;
  paragraphIndex!: ParagraphIndex;
  paragraphBadges!: ParagraphBadges;
  // M8 (規劃書 06 §9.7, 01): the iPhone bottom sheet, and the switch that
  // sends word cards / paragraph discussions there or to the sidebar.
  sheet!: WordSheet;
  surfaces!: WordSurfaces;
  speaker!: Speaker;
  // 備份與還原 (settings). Restores go through the services below, which
  // reload what it wrote (src/services/backup/restorePlan.ts).
  backups!: BackupService;
  private livePreviewHint!: LivePreviewHint;
  private importing = new Set<string>();
  private enrichQueue: VocabEntry[] = [];
  private enriching = false;
  // 1017: words whose lookup couldn't reach the dictionary (offline, a
  // Wi-Fi that intercepts HTTPS…) — tried again when the app comes back
  // to the foreground or the network returns.
  private unreachable = new Set<string>();
  private lastNetworkRetry = 0;
  private unloaded = false;

  async onload() {
    this.storage = new ObsidianStorage(this);
    this.vocabData = cleanupTombstones(await loadMigrated(this.storage));

    this.store = new VocabStore(this.vocabData, (data) => this.storage.writeShard("data", data));
    this.dictionary = new DictionaryService(new ObsidianHttp());
    this.applyLocale();
    // iOS: the first speechSynthesis call can be silent unless the voice
    // list was asked for once beforehand. The same Speaker is the
    // Pronouncer's system voice (ui/kit/pronounce.ts).
    this.speaker = sharedSpeaker();
    this.speaker.warmUp();
    // 🔊 (1005 回饋第 12 項): before anything can pronounce a word — the
    // shared Pronouncer is built on first use with this config.
    configurePronouncer({
      source: () => resolveUiPrefs(this.store.settings.ui).pronounceSource,
      // Failed recording URLs, remembered on this device for 7 days.
      deviceState: new ObsidianDeviceState(this.app),
      // 規劃書 15 §2.2: only the user's own 🔊 presses (card autoplay isn't one).
      onPressed: (w) => this.learner?.recordWordTouch({ word: w, kind: "pronounce", saved: this.isWordSaved(w) }),
    });

    // AI (M3): service + settings tab. AI stays off until enabled in settings.
    const { ai, keys } = createAiService(this.store, createAiPorts(this.app, this.storage));
    this.ai = ai;
    // Exam word lists: loaded from a vault folder once the layout is ready
    // (see registerWordlistEvents), then every opened note is scanned in
    // the background and list words are underlined in reading view.
    this.wordlists = new WordlistService({
      source: new ObsidianWordlists(this.app),
      settings: () => this.wordlistSettings(),
    });
    this.noteImports = new NoteImports(this.storage);
    await this.noteImports.load();
    this.examWordIndex = new EntryWordIndex(this.store);

    // The host callbacks only run on a backup / restore, once onload has
    // built every service they touch.
    this.backups = new BackupService({
      storage: this.storage,
      host: {
        flush: async () => {
          await Promise.all([this.store.flush(), this.srs.flush(), this.threads.flush(), this.learn.flush(), this.grammar.flush(), this.learner.flush()]);
        },
        reload: async () => {
          await Promise.all([this.threads.reload(), this.learn.reload(), this.grammar.reload(), this.learner.reload(), this.srs.reloadLogs(), this.noteImports.load()]);
        },
        applyData: (data) => {
          this.vocabData = data;
          this.store.replace(data);
        },
        restored: (changes) => this.afterRestore(changes),
      },
    });

    const settingsCtx = {
      app: this.app,
      store: this.store,
      ai,
      keys,
      wordlists: this.wordlists,
      backups: this.backups,
      applyLocale: () => this.applyLocale(),
      onWordlistsChanged: (change: "display" | "scan" | "reload") => void this.onWordlistsChanged(change),
      onAiEnabledChanged: () => this.paragraphBadges?.refresh(),
    };
    this.addSettingTab(new VocabSettingsTab(this.app, this, settingsCtx, SETTINGS_SECTIONS));
    this.srs = new SrsService({ store: this.store, storage: this.storage });

    // M4: word discussions. The selection tracker remembers the last text
    // highlighted in a note so the AI tab can attach it to the next question.
    this.notes = new ObsidianNotes(this.app);
    // One ObsidianVault for the paragraph anchors (M5) and the plugin's
    // notes (M6, below); register() must run before the layout is ready so
    // the metadata cache's first "resolved" isn't missed.
    this.vault = new ObsidianVault(this.app);
    this.vault.register(this);
    // M5: paragraph discussions. Anchors are block ids (or text hashes in
    // hash mode); the mode is read from the settings on every new anchor.
    this.anchors = new ParagraphAnchorService({
      vault: this.vault,
      mode: () => resolveAnchorSettings(this.store.settings).mode,
    });
    this.device = new ObsidianDeviceState(this.app);
    this.buddyWiring = new BuddyWiring(this);
    this.threads = new ThreadService({
      storage: this.storage,
      store: this.store,
      ai,
      notes: this.notes,
      anchors: this.anchors,
      // 學習夥伴 (規劃書 15 §7.3): what the buddy knows about the learner.
      buddyContext: (taskId) => this.buddyBackground(taskId),
      // 隨機分享最近讀的: paragraphs discussed and words touched in the last two weeks.
      shareMaterial: async () => {
        await this.loadLearner();
        const items = collectShareItems({
          threads: this.threads.allThreads(),
          entries: this.store.entries,
          touches: this.learner.wordTouches(),
          now: new Date(),
        });
        // A word comes with the paragraph it was saved from, when there is one.
        const sources = new Map<string, WordSourceText>();
        for (const item of items) {
          if (item.kind !== "word") continue;
          const entry = this.store.entries.find((e) => !e.deletedAt && e.word.toLowerCase() === item.word);
          const src = entry ? await findWordSource(entry, this.notes) : null;
          if (src) sources.set(item.word, { title: src.title, paragraph: src.paragraph });
        }
        return attachWordSources(items, (w) => sources.get(w));
      },
      // 對話十則存檔: ten questions of a buddy chat become a note in the discussions folder.
      buddyArchive: {
        folder: () => this.files.paths().threads,
        exists: (p) => this.vault.exists(p),
        create: (p, c) => this.vault.create(p, c),
        process: (p, fn) => this.vault.process(p, fn),
        findNote: (id) => this.vault.findManaged("ai-note", id),
        onSaved: (path) => new Notice(t("buddy.archived", { path })),
        digestReady: () => this.ai.status() === "ready",
        isSavedWord: (w) => this.isWordSaved(w),
        // 單字頁 of a word in the list; null when it has none yet.
        wordLink: (w) => {
          const entry = this.store.entries.find((e) => !e.deletedAt && e.word.toLowerCase() === w.toLowerCase());
          if (!entry) return null;
          const path = this.exporter.wordPagePath(entry.id, entry.word);
          return this.vault.exists(path) ? path : null;
        },
      },
      onAsked: (e) => this.learner?.recordAsk(e),
      // 規劃書 18 P2: 帶你去、小驚喜、整理時的知識點.
      navTargets: () => this.buddyWiring.navTargets(),
      surpriseHint: (text) => this.buddyWiring.surpriseHint(text),
      onSurpriseShown: (k) => this.buddyWiring.onSurpriseShown(k),
      onSurpriseVote: (k, v) => this.buddyWiring.onSurpriseVote(k, v),
      activeGoals: () => this.buddyWiring.activeGoals(),
      saveTopicLog: (e) => this.learner?.addTopicLog(e),
      digestRefs: () => this.buddyWiring.digestRefs(),
      validRef: (id) => this.buddyWiring.validRef(id),
      onDiscussed: (anchor, ok) => void this.glosses?.afterDiscussion(anchor, ok),
      // 長期記憶 (規劃書 18 P3 §5.3).
      saveMemory: (n) => this.learner?.setBuddyMemory(appendMemory(this.learner.buddyMemory(), n, new Date())),
    });

    // M7: word families, verb usage and trivia. learn.json loads lazily,
    // the first time one of them is used.
    this.learn = new LearnStore({ storage: this.storage });
    this.grammar = new GrammarStore({ storage: this.storage });
    this.learner = new LearnerStore({ storage: this.storage });
    this.glosses = new GlossService({
      ai,
      learner: this.learner,
      notes: this.notes,
      level: () => this.store.settings.learner?.level ?? "",
      entry: (id) => this.store.entries.find((e) => e.id === id && !e.deletedAt),
      paragraphText: async (anchor) => {
        const where = await this.anchors.resolve(anchor);
        return where.status === "found" ? where.section.text : null;
      },
      aiReady: () => this.ai.status() === "ready",
    });
    this.noteGlosses = new NoteGlossCache({ read: (path) => this.notes.read(path), forNote: (md) => this.glosses.forNote(md) });
    this.learner.events.on("gloss:change", () => this.noteGlosses.invalidate());
    this.learner.events.on("learner:reloaded", () => this.noteGlosses.invalidate());
    // 第十九波 D1 (1016 #6-#8): reading log.
    this.reading = new ReadingTracker(
      {
        isPluginNote: (path) => pluginNoteKind(this.frontmatterOf(path)) !== null,
        read: (path) => this.notes.read(path),
      },
      this.learner
    );
    this.grammarVisuals = new VisualService({ ai });
    this.grammarQuestions = new QuestionService({
      grammar: this.grammar,
      ai,
      recentWords: () => this.recentWords(),
      // R1: grammar topics share the flashcards' target retention.
      retention: () => this.srs.settings().retention,
      // R2: sentences the learner read, from the 文法解析 answers.
      sightings: () => grammarSightings(this.threads.paragraphThreads()),
      useMySentences: () => resolveGrammarSettings(this.store.settings.grammar).useMySentences,
      // 第十六波 G: 待答池, 錯題區 and learning events; the learner's level
      // picks the starting stage when the filter names none.
      learner: this.learner,
      level: () => this.store.settings.learner?.level ?? "",
    });
    // 第十七波: 常用字 / 單字情境 / 混合 share one scenario service.
    const scenarioDeps = {
      ai,
      learner: this.learner,
      recentWords: () => this.recentWords(),
      level: () => this.store.settings.learner?.level ?? "",
      // C6: a scenario word answered wrong is one FSRS Again.
      rateVocabAgain: (id: string) => {
        const entry = this.store.entries.find((e) => e.id === id);
        if (entry) void this.srs.rate(entry, Rating.Again, "en-zh");
      },
    };
    this.scenario = new ScenarioService(scenarioDeps);
    // 1030 #4: each note's 「複習這篇筆記」 has its own pool lane.
    const noteScenarios = new Map<string, ScenarioService>();
    this.noteScenario = (path) => {
      let s = noteScenarios.get(path);
      if (!s) noteScenarios.set(path, (s = new ScenarioService({ ...scenarioDeps, lane: `note:${path}` })));
      return s;
    };
    // 第十七波 Z: the one read point for how far the learner has got.
    this.learnerModel = new LearnerModel({
      vocab: () => this.store.entries,
      grammar: this.grammar,
      learner: this.learner,
      reviews: () => this.srs.reviewLogs(),
      level: () => this.store.settings.learner?.level ?? "",
    });
    setProfileDeps({ learnerModel: this.learnerModel });
    // 規劃書 17 §1.6: Buddy 的話 on the grammar map.
    this.grammarNote = new GrammarNoteService({
      ai,
      learner: {
        ensureLoaded: () => this.loadLearner(),
        learnEvents: () => this.learner.learnEvents(),
        grammarNote: () => this.learner.grammarNote(),
        setGrammarNote: (n) => this.learner.setGrammarNote(n),
      },
      aiReady: () => this.ai.status() === "ready",
      background: () => this.buddyBackground("grammar.recentNote"),
      topicTitle: (id) => topicById(id)?.title ?? id,
      answerOf: (qid) => this.grammar.question(qid)?.answer,
      dueTitles: () => dueTopics(GRAMMAR_TOPICS, (id) => this.grammar.progress(id), new Date()).map((t) => t.title),
    });
    // 規劃書 18 P3 §6.2 ③: 知識點卡. 「你現在的理解」 is rewritten in the
    // background once 3 new harvests have piled up.
    this.cardService = new CardService({
      ai,
      learner: this.learner,
      goals: () => this.learner.goals(),
      label: (key) => this.buddyWiring.knowledgeLabel(key),
      aiReady: () => this.ai.status() === "ready",
      readNoteSection: (path, threadId, start) => this.buddyWiring.readNoteSection(path, threadId, start),
    });
    const rewriteCards = () => {
      if (this.cardService.views().some((c) => c.needsRewrite)) void this.cardService.rewriteDue().catch((e) => console.error("Vocab Tracker: rewriting knowledge cards failed", e));
    };
    this.register(this.learner.events.on("topicLog:change", rewriteCards));
    // 規劃書 17 M2: 我的目標.
    this.goals = new GoalService({
      ai,
      store: {
        ensureLoaded: () => this.loadLearner(),
        goals: () => this.learner.goals(),
        upsertGoal: (g) => this.learner.upsertGoal(g),
      },
      providers: () => this.goalProviders(),
      aiReady: () => this.ai.status() === "ready",
      planContext: async () => ({ ...(await this.planContext("goal.plan")), pace: paceLines(answerPace(this.learner.learnEvents())) }),
      // 階段小結: what the learner practised and which knowledge points came up.
      recapContext: async (goalId, stageId) => {
        const g = this.learner.goals().find((x) => x.id === goalId);
        const sv = g ? buildStageView(g, this.stageProviders(), new Date()) : null;
        const practices = (sv?.stages.find((s) => s.id === stageId)?.practices ?? []).map((p) => `${p.label}（${p.done}/${p.total}）`).join("\n");
        const cards = cardsOfStage(this.cardService.views(), goalId, stageId)
          .map((c) => c.title + (c.understanding ? `：${c.understanding}` : ""))
          .join("\n");
        return { practices, cards, background: await this.buddyBackground("goal.recap") };
      },
      difficulty: (id) => topicById(id)?.difficulty,
      order: (id) => GRAMMAR_TOPICS.findIndex((t) => t.id === id),
      topicStatus: (id) => this.topicStatusMap().get(id) ?? "new",
      addWord: (w) => this.addGoalWord(w),
      stagePlanner: {
        placement: () => this.learner.placement(),
        wordState: this.stageWordState(),
        context: async () => ({
          ...(await this.planContext("goal.stages")),
          dailyMinutes: this.store.settings.learner?.dailyMinutes ?? 15,
          actualMinutes: this.buddyWiring.actualMinutes(),
        }),
      },
    });
    // 規劃書 18 P3 §6: 跟 Buddy 改目標 (only stages that have not started).
    this.goalAdjust = new GoalAdjust({
      ai,
      store: { ensureLoaded: () => this.loadLearner(), goals: () => this.learner.goals(), upsertGoal: (g) => this.learner.upsertGoal(g) },
      aiReady: () => this.ai.status() === "ready",
      catalog: () => catalogPromptList(),
      hasTopic: (id) => !!topicById(id),
    });
    // 規劃書 18 P1: each day a small batch of the current stage's words goes into the vocab list.
    const feeder = new StageWordFeeder({
      goals: () => this.learner.goals(),
      entries: () => this.store.entries,
      wordState: this.stageWordState(),
      dailyMinutes: () => this.store.settings.learner?.dailyMinutes ?? 15,
      addWord: (w) => this.addGoalWord(w, { quiet: true }),
      care: () => this.learner.care(),
    });
    const feed = () => void this.loadLearner().then(() => feeder.run()).catch((e) => console.error("Vocab Tracker: stage word feeder failed", e));
    this.app.workspace.onLayoutReady(feed);
    this.registerInterval(window.setInterval(feed, 60 * 60 * 1000));
    this.register(this.learner.events.on("goal:change", feed));
    this.goalWrite = new GoalWriteService({
      ai,
      aiReady: () => this.ai.status() === "ready",
      vault: {
        exists: (p) => this.vault.exists(p),
        create: (p, c) => this.vault.create(p, c),
        process: (p, fn) => this.vault.process(p, fn),
        read: (p) => this.vault.read(p),
        list: (folder) => {
          const f = this.app.vault.getAbstractFileByPath(folder);
          return f instanceof TFolder ? f.children.map((c) => c.path) : [];
        },
      },
      folder: () => this.files.paths().goals,
      goals: this.goals,
      topicTitle: (id) => topicById(id)?.title,
    });
    // 複習這些單字: the vocab tab's 「我的目標」 chip.
    setVocabGoalSource({
      options: () =>
        this.goals
          .list()
          .filter((g) => this.goalWordIds(g.id).length > 0)
          .map((g) => ({ id: g.id, label: g.title.zh || g.text })),
      wordIds: (id) => this.goalWordIds(id),
    });
    const goalQuestions = new Map<string, QuestionService>();
    this.goalQuestions = (goalId) => {
      let q = goalQuestions.get(goalId);
      if (!q) {
        q = new QuestionService({
          grammar: this.grammar,
          ai,
          recentWords: () => this.recentWords(),
          retention: () => this.srs.settings().retention,
          sightings: () => grammarSightings(this.threads.paragraphThreads()),
          useMySentences: () => resolveGrammarSettings(this.store.settings.grammar).useMySentences,
          learner: this.learner,
          level: () => this.store.settings.learner?.level ?? "",
          lane: goalLane(goalId),
          sceneHint: () => this.goals.get(goalId)?.text,
        });
        goalQuestions.set(goalId, q);
      }
      return q;
    };
    this.families = new FamilyService({
      ai,
      vocab: this.store,
      learn: this.learn,
      dictionary: this.dictionary,
      // 1009 #5: a word added from 字族樹 gets its exam labels, like addWordToVocab.
      examLabelsFor: (w) => this.examLabels(this.wordlists.match(w)?.tags ?? []),
    });
    this.emoji = new EmojiService({ ai, vocab: this.store, learn: this.learn, aiReady: () => this.ai.status() === "ready" });
    this.diary = new DiaryService({
      ai,
      aiReady: () => this.ai.status() === "ready",
      learner: this.learner,
      vocab: this.store,
      learn: this.learn,
      likedWords: (p) => this.likedWordsOfNote(p),
      vault: {
        exists: (p) => this.vault.exists(p),
        create: (p, c) => this.vault.create(p, c),
        process: (p, fn) => this.vault.process(p, fn),
        read: (p) => this.vault.read(p),
        list: (folder) => {
          const f = this.app.vault.getAbstractFileByPath(folder);
          return f instanceof TFolder ? f.children.map((c) => c.path) : [];
        },
        frontmatterOf: (p) => this.frontmatterOf(p),
      },
      folder: () => this.files.paths().diary,
      level: () => this.store.settings.learner?.level ?? "",
      settings: () => resolveDiarySettings(this.store.settings.diary),
      labels: () => ({ subtitleFrom: "", disclaimer: t("diary.disclaimer") }),
      ready: async () => {
        await Promise.all([this.learner.ensureLoaded(), this.learn.ensureLoaded()]);
      },
    });
    this.report = new ReportService({
      model: this.learnerModel,
      // 第二十三波 R7: levels the AI gave to words outside the CEFR-J list.
      setWordCefr: (entries) => this.learner.setWordCefr(entries),
      vocab: this.store,
      vault: {
        exists: (p) => this.vault.exists(p),
        create: (p, c) => this.vault.create(p, c),
        process: (p, fn) => this.vault.process(p, fn),
        list: (folder) => {
          const f = this.app.vault.getAbstractFileByPath(folder);
          return f instanceof TFolder ? f.children.map((c) => c.path) : [];
        },
        frontmatterOf: (p) => this.frontmatterOf(p),
      },
      folder: () => this.files.paths().report,
      story: {
        visits: (from, to) => this.learner.readingBetween(from, to),
        events: () => this.learner.learnEvents({ track: "vocab" }),
        likedWords: (p) => this.likedWordsOfNote(p),
      },
      enabled: () => resolveReportSettings(this.store.settings.report).enabled,
      ai,
      aiReady: () => this.ai.status() === "ready",
      // asks[] is backfilled from threads.json in loadLearner().
      ready: () => this.loadLearner(),
      // 詳細分析／回顧 (規劃書 15 §6): the discussions, wrong answers' questions, report notes.
      threads: () => this.threads.allThreads(),
      practiceQuestion: (id) => {
        const q = this.learner.practiceQuestion(id);
        if (q) return { prompt: q.text, answer: q.options.find((o) => o.id === q.answerId)?.text ?? "" };
        const g = this.grammar.question(id);
        return g ? { prompt: g.stem, answer: g.answer } : undefined;
      },
      read: (p) => this.readNote(p),
    });
    // Word DNA (規劃書 09 §7, A8/A9): splits liked words into morphemes in
    // the background and backs the vocab-dna block's chat.
    this.morphemes = new MorphemeService({
      ai,
      vocab: this.store,
      learn: this.learn,
      dictionary: this.dictionary,
      threads: this.threads,
      examLabelsFor: (w) => this.examLabels(this.wordlists.match(w)?.tags ?? []),
      dailyBatches: () => this.store.settings.ai.dnaDailyBatches ?? 10,
      budget: { load: loadDnaBudget, save: saveDnaBudget },
      aiReady: () => this.ai.status() === "ready",
    });
    this.verbs = new VerbUsageService({ ai, vocab: this.store, learn: this.learn });
    this.trivia = new TriviaService({
      threads: this.threads,
      vocab: this.store,
      learn: this.learn,
      // A4（1006 #15）：單字頁「來一則」／冷知識頁指定一個字，問到答案後
      // 自動 like 這個字。autoLike 比 trivia 晚建立，用 closure 延後讀取。
      onAsked: (id) => void this.autoLike?.likeEntry(id),
    });

    // Wave 7 Y — 自動 like (1006 #15)：單字討論、找字族、產生用法、複習、
    // 冷知識指定字 都算「真的用到」，補 like 回去。見 AutoLike 開頭註解。
    this.autoLike = new AutoLike({
      store: this.store,
      threads: this.threads,
      family: this.families,
      verbs: this.verbs,
      srs: this.srs,
    });
    // 必須在任何 UI 有機會呼叫 ask()/setPinned() 之前 await，見 AutoLike.init() 註解。
    await this.threads.ensureLoaded();
    // Wave 7 Y — 一次性回填 (1006 #23)：舊資料的 liked 欄位全是 undefined，
    // 用既有訊號（討論串、複習、用法…）決定哪些字算已經 like 過。
    const likeMigrated = await this.store.backfillLiked(likeBackfillDecider({ threads: this.threads }));
    if (likeMigrated) console.log(`Vocab Tracker: backfilled liked for ${likeMigrated} entries`);
    await this.autoLike.init();

    // 第八波 R2 — 側欄點單字 → 捲到筆記裡的位置；單字頁返回時還原 (1006-2 #7-9 #15-16)。
    this.locator = createWordLocator(this.app, {
      inflections: () => resolveWordlistSettings(this.store.settings.wordlists).inflections,
    });
    this.returnNav = createReturnNav(this.app, this.locator);

    this.selection = new SelectionTracker(this.app);
    this.registerDomEvent(document, "selectionchange", () => this.selection.update());
    // 規劃書 18 P2: the Buddy page's hooks and the floating orb.
    setBuddyPageHooks(this.buddyWiring.pageHooks());
    // §4.3: back in the foreground (iOS resumes the app instead of
    // restarting it), pick up threads / learn / reviews another device
    // synced meanwhile — that sync doesn't fire onExternalSettingsChange
    // unless data.json changed too. Each reload writes the union back if
    // this device has something the synced copy lacks.
    this.registerDomEvent(document, "visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      void this.threads.reload();
      void this.learn.reload();
      void this.grammar.reload();
      void this.learner.reload();
      void this.srs.reloadLogs();
    });

    // M6: the plugin's notes. ExportService keeps 單字/<word>.md,
    // 討論串/<文章>.ai.md and 冷知識.md's saved list in step with the data;
    // EntryFilesService owns the entry files (單字卡.md…) and follows
    // article renames/deletes (規劃書 06 §4.6, §8). Both use this.vault.
    this.exporter = new ExportService({
      vault: this.vault,
      data: createExportData({
        entries: () => this.store.entries,
        threads: this.threads,
        learn: this.learn,
        notes: this.notes,
      }),
      folders: () => this.files.exportFolders(),
      taskLabel: (taskId) => {
        const label = ai.tasks.get(taskId)?.label;
        return label ? t(label) : undefined;
      },
    });
    this.exporter.watchThreads(this.threads.events);
    this.exporter.watchLearn(this.learn.events);
    this.exporter.watchUsage(this.verbs.events);
    // 1101: take an old 「收藏」 section out of Eureka.md (no-op when it has none).
    this.app.workspace.onLayoutReady(() => this.exporter.triviaChanged());
    this.files = new EntryFilesService({
      vault: this.vault,
      settings: () => this.store.settings.files,
      seeds: new SeedRecord(this.storage),
      export: this.exporter,
      paragraphs: this.threads,
      isArticle: (p) => /\.md$/i.test(p) && !/\.ai\.md$/i.test(p) && this.isImportable(p),
    });
    // 文法主題頁: <入口檔資料夾>/Grammar/<title>.md, made on first open.
    this.grammarPages = new GrammarPages({
      vault: this.vault,
      folder: () => this.files.paths().folder,
      openPath: (p) => this.openNote(p),
    });
    // handleRename moves the paragraph anchors itself (folders too), then
    // the article's .ai.md; the source-path handler below stays as is.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => void this.files.handleRename(oldPath, file.path, file instanceof TFolder))
    );
    this.registerEvent(this.app.vault.on("delete", (file) => this.files.handleDelete(file.path, file instanceof TFolder)));
    // 1017: an article deleted and loaded again (Reading Feed) gets its ^vt
    // ids and ==word== highlights back. After layout-ready: the vault's
    // initial load fires "create" for every file.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(
        this.app.vault.on("create", (file) => {
          if (file instanceof TFile && file.extension === "md") void this.restoreArticle(file);
        })
      );
      // Out of the way of startup.
      window.setTimeout(() => void this.restoreLostArticles().catch((e) => console.error("Vocab Tracker: restore sweep failed", e)), 5000);
    });

    // Keeps families / saved trivia / saved verb usages in step with a
    // word deleted, renamed or just learned (規劃書 06 §4.1, W6).
    // init() seeds the baseline before the listener below runs, so every
    // word already in the list isn't treated as "just added".
    this.linkage = new EntryLinkageService({
      learn: this.learn,
      vocab: this.store,
      wordPageExists: (id, word) => this.vault.exists(this.exporter.wordPagePath(id, word)),
      threadCount: (id) => this.threads.wordQuestionCount(id),
      morphemes: { queue: (ids) => this.morphemes.queue(ids) },
    });
    this.linkage.init();
    this.register(this.store.events.on("data:changed", () => void this.linkage.sync()));

    // Word pages: buttons next to the managed section headings (the
    // vocab-word header block itself is in registerBlocks below).
    this.registerMarkdownPostProcessor(
      createWordPageDecorator({
        app: this.app,
        entry: (id) => this.store.entries.find((e) => e.id === id),
        frontmatterOf: (p) => this.frontmatterOf(p),
        counts: (entry) => this.exporter.wordSectionCounts(entry.id) ?? undefined,
        families: this.families,
        verbs: this.verbs,
        trivia: this.trivia,
        // The bottom sheet on iPhone.
        openInSidebar: (entry) => this.surfaces.openWordCard(entry.id, "ai"),
        notify: (m) => new Notice(m),
      })
    );
    // The plugin's own notes: 「屬性」 folded / small, no doubled title.
    new PluginNoteChrome(this.app).attach(this);
    // 1030 #4: 「複習這篇筆記」 under the title of the user's notes.
    this.sentences = new SentencesHub();
    this.noteReviewPanels = new NoteReviewPanels(this);
    this.noteReviewPanels.attach(this);

    // Sidebar
    this.registerView(
      VOCAB_VIEW_TYPE,
      (leaf) => new VocabSidebarView(leaf, this)
    );
    // Full-screen Word Galaxy (09 §6.1), opened by a galaxy block's 展開.
    this.registerView(GALAXY_VIEW_TYPE, (leaf) => new GalaxyView(leaf, this));
    // 字族樹.md opens as the full-screen galaxy in the same tab (1007-2 #6).
    installGalaxyOpen(this);

    // iPhone: word cards and paragraph discussions open in a bottom sheet
    // instead (WordSurfaces decides per call; iPad/desktop keep the sidebar).
    this.sheet = this.addChild(new WordSheet(this));
    this.surfaces = new WordSurfaces({
      form: currentFormFactor,
      sheet: this.sheet,
      revealSidebar: async () => (await this.activateSidebar()).view as VocabSidebarView,
      existingSidebar: () => this.sidebarView(),
    });
    this.livePreviewHint = new LivePreviewHint({
      form: currentFormFactor,
      enabled: () => resolveUiPrefs(this.store.settings.ui).livePreviewHint,
      notify: (text, actions) => actionNotice(text, actions, 8000),
      switchToReading: () => void this.switchToReadingView(),
      disable: () =>
        void this.store.updateSettings((s) => {
          s.ui.livePreviewHint = false;
        }),
    });

    // M5: the ✦ next to paragraphs in reading view (hover to ask; ✦ n once
    // a paragraph has a discussion). The index follows the threads.
    this.paragraphIndex = new ParagraphIndex();
    this.register(this.paragraphIndex.attach(this.threads));
    this.paragraphBadges = new ParagraphBadges({
      index: this.paragraphIndex,
      onOpen: (ref) => void this.openParagraph(ref),
      showGhost: () => this.store.settings.ai.enabled,
      frontmatterOf: (p) => this.frontmatterOf(p),
      rerender: (path) => {
        for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
          const view = leaf.view;
          if (view instanceof MarkdownView && view.file?.path === path && view.getMode() === "preview") {
            rerenderKeepingScroll(view);
          }
        }
      },
    });
    this.register(this.paragraphBadges.attach());
    this.registerMarkdownPostProcessor(this.paragraphBadges.process);

    // 規劃書 19: 挖空 in story notes. Before the highlighters, which skip
    // its cells.
    this.storyCloze = new StoryCloze({
      app: this.app,
      entries: () => this.store.entries,
      inflections: () => this.wordlistSettings().inflections,
      prefs: (path) => this.noteReviewPanels.prefsFor(path),
      frontmatterOf: (p) => this.frontmatterOf(p),
      learner: this.learner,
      scenario: (path) => this.noteScenario(path),
    });
    this.register(() => this.storyCloze.closePopup());
    this.registerMarkdownPostProcessor(this.storyCloze.process);

    // Saved words highlighted in every note, not only the one they were
    // added from. Before processMarks (it makes these clickable too) and
    // the exam underline (which skips <mark>).
    const vocabHighlight = new VocabHighlighter({
      entries: () => this.store.entries,
      enabled: () => resolveUiPrefs(this.store.settings.ui).highlightSaved,
      inflections: () => this.wordlistSettings().inflections,
      rerender: () => this.rerenderReadingViews(),
      redecorate: (el) => {
        el.querySelectorAll<HTMLElement>(`mark.${VOCAB_AUTO_CLS}`).forEach((mark) => this.bindMark(mark));
        this.underlineExamWords(el);
      },
      // 挖空 turns liked words into blanks: those notes do need a re-render.
      wordsChanged: () => {
        for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
          const view = leaf.view;
          if (view instanceof MarkdownView && view.file && this.noteReviewPanels.prefsFor(view.file.path).cloze === true) {
            rerenderKeepingScroll(view);
          }
        }
      },
    });
    this.register(this.store.events.on("data:changed", () => vocabHighlight.refresh()));
    this.registerMarkdownPostProcessor(vocabHighlight.process);

    // Click handler for ==highlights== in reading mode
    this.registerMarkdownPostProcessor(this.processMarks.bind(this));

    // Underline exam-list words in reading mode (view-only)
    this.registerMarkdownPostProcessor((el) => this.underlineExamWords(el));

    // Click any plain English word in reading mode
    this.registerDomEvent(document, "click", this.handleReadingClick.bind(this));

    // vocab-* code blocks (dashboard, flashcards, word header…; §9.6)
    registerBlocks(this);
    this.addCommand({
      id: "write-last-week-report",
      name: t("command.report.write"),
      callback: () => {
        const key = previousWeek(this.report.today()).key;
        void this.report.write(key, { overwrite: true }).then((r) => {
          if (r === "written") new Notice(t("dashboard.report.written", { key }));
          else if (r === "empty") new Notice(t("dashboard.report.empty"));
        });
      },
    });
    this.addCommand({
      id: "open-flashcards",
      name: t("command.openFlashcards"),
      callback: () => this.openFlashcards(),
    });
    this.addCommand({
      id: "open-families",
      name: t("command.openFamilies"),
      callback: () => this.openEntryFile("families"),
    });
    this.addCommand({
      id: "open-verbs",
      name: t("command.openVerbs"),
      callback: () => this.openEntryFile("verbs"),
    });
    this.addCommand({
      id: "open-trivia",
      name: t("command.openTrivia"),
      callback: () => this.openEntryFile("trivia"),
    });
    this.addCommand({
      id: "open-buddy",
      name: t("command.buddy.open"),
      callback: () => this.openEntryFile("buddy"),
    });
    this.addCommand({
      id: "new-goal",
      name: t("command.goal.new"),
      callback: () => openGoalModal(this),
    });
    this.addCommand({
      id: "open-dna",
      name: t("command.openDna"),
      callback: () => this.openEntryFile("dna"),
    });

    // Command palette
    this.addCommand({
      id: "toggle-exam-highlight",
      name: t("command.toggleExamHighlight"),
      callback: () => this.updateWordlistSettings({ highlight: !this.wordlistSettings().highlight }),
    });
    this.addCommand({
      id: "import-exam-words",
      name: t("command.importExamWords"),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md" || this.wordlists.index.isEmpty) return false;
        if (!checking) void this.importExamWords(file);
        return true;
      },
    });
    this.addCommand({
      id: "reload-wordlists",
      name: t("command.reloadWordlists"),
      callback: () => this.wordlists.reload(),
    });

    this.addCommand({
      id: "open-vocab-sidebar",
      name: t("command.openSidebar"),
      callback: () => this.activateSidebar(),
    });
    this.addCommand({
      id: "open-vocab-list",
      name: t("command.openList"),
      callback: () => this.openVocabFile(),
    });

    // Ribbon entry to the word list: the sidebar on iPad/desktop, the
    // vocab-dashboard note on iPhone — the right sidebar there is a
    // full-screen drawer over the article (規劃書 01 §2, §3.1).
    this.addRibbonIcon("book-open", t("ribbon.openWordList"), () => {
      void (currentFormFactor() === "phone" ? this.openVocabFile() : this.activateSidebar());
    });

    // Notes in the vocab folder open in reading mode (1007-2 #3).
    installOpenInPreview(this, () => this.files.paths().folder);

    // Keep the sidebar scoped to whatever note is in front
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.refreshSidebar())
    );
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.refreshSidebar();
        // First time a note is opened (or since it last changed): count its
        // exam words in the background so the sidebar has them ready.
        if (file) void this.scanNote(file);
      })
    );

    // Keep tracked entries pointed at their source note when it's moved/renamed
    this.registerEvent(
      this.app.vault.on("rename", async (file, oldPath) => {
        if (!(file instanceof TFile)) return;
        const changed = updateSourcePaths(this.vocabData.entries, oldPath, file.path);
        if (changed.length) await this.store.touchMany(changed);
        await this.noteImports.rename(oldPath, file.path);
      })
    );

    this.app.workspace.onLayoutReady(() => {
      // iPhone's right-swipe sidebar (規劃書 01 §2): quietly hang our tab
      // off it, next to Obsidian's own Links/Outline — never revealed, so
      // it doesn't jump in front of the article the way activateSidebar()
      // would. iPad/desktop already get a leaf the normal way (tapping a
      // tracked word routes through WordSurfaces → activateSidebar()).
      if (currentFormFactor() === "phone" && resolveUiPrefs(this.store.settings.ui).sidebarOnPhone) {
        void this.ensureSidebarLeaf();
      }
      void this.ensureVocabFile();
      // Entry files never created before (one the user deleted stays deleted).
      void this.files.ensureAll();
      // Wave 16 F: the learner shard (練習中心 filters read it) and the
      // one-time move of grammar answers into it.
      void this.loadLearner();
      // 第十九波 D2b: yesterday's diary, once per day (skipped when it exists).
      void this.diary.maybeWriteYesterday();
      // 第二十波: last week's learning report, once per week (skipped when it exists).
      void this.report.maybeWriteLastWeek();
      this.registerWordlistEvents();
      void this.wordlists.reload();
      // Words whose dictionary fetch never finished (closed mid-queue,
      // offline…) get another try every startup.
      this.registerDomEvent(window, "online", () => this.retryUnreachable());
      this.registerDomEvent(document, "visibilitychange", () => {
        if (document.visibilityState === "visible") this.retryUnreachable();
      });
      const timer = window.setTimeout(
        () => {
          this.enqueueEnrich(entriesMissingDefinition(this.store.entries));
          void this.refreshStaleDictionaries();
        },
        RESUME_ENRICH_DELAY_MS
      );
      this.register(() => window.clearTimeout(timer));
      // Word DNA (A8): background auto-拆字 for liked words, after the
      // workspace has had a moment to settle.
      const dnaTimer = window.setTimeout(() => this.morphemes.startAuto(), DNA_AUTO_START_DELAY_MS);
      this.register(() => window.clearTimeout(dnaTimer));
    });
    // 規劃書 18 P2: the floating orb — last, it reads files/ai on its first refresh.
    this.addChild(new BuddyOrb(this.buddyWiring.orbDeps()));
  }

  // So a debounced write (VocabStore's 500ms coalescing) isn't lost if
  // Obsidian closes right after an edit, before the timer fires.
  async onunload() {
    // Stop any 🔊 playback and release cached recordings.
    disposePronouncer();
    // 愛心句: stop playing and take the floating bar away.
    this.sentences?.dispose();
    setBuddyPageHooks(null);
    this.unloaded = true;
    // Any pending undoable delete (row.ts's 10 秒復原窗) sends now, before
    // the services it would write to go away.
    flushUndoables();
    this.autoLike?.dispose();
    this.examWordIndex?.dispose();
    this.returnNav?.dispose();
    // Threads first: it saves in-flight answers as stopped with their text
    // so far, before ai.dispose() aborts the requests.
    this.threads?.dispose();
    this.ai?.dispose();
    await Promise.all([this.store.flush(), this.srs.flush(), this.threads?.flush(), this.learn?.flush(), this.grammar?.flush(), this.learner?.flush()]);
    // Last: the steps above can still announce changes (stopped answers).
    await this.exporter?.flush();
    this.exporter?.dispose();
  }

  // 學習夥伴 (規劃書 15 §7.3): what Buddy knows about the learner. The
  // recent discussions only go with 「聊聊最近讀的」 and the learner's own
  // questions / suggested topics.
  private async buddyBackground(taskId: string): Promise<string> {
    const latest = await this.report?.latest();
    const md = latest ? ((await this.readNote(latest.path)) ?? "") : "";
    const wordOf = (id: string) => this.store.entries.find((e) => e.id === id)?.word;
    const recent = taskId === "buddy.share" || taskId === "buddy.custom" ? recentDiscussions(this.threads.allThreads(), wordOf, new Date()) : [];
    let goals = "";
    try {
      goals = this.buddyWiring.goalsContext();
    } catch (e) {
      console.error("Vocab Tracker: goals context failed", e);
    }
    return buddyContext(this.learnerModel.snapshot(), md, recent, this.learner?.buddyMemory(), goals);
  }

  // What goal.plan / goal.stages need to know about the learner.
  private async planContext(taskId: string) {
    const st = this.topicStatusMap();
    const ids = (want: string) => [...st].filter(([, s]) => s === want).map(([id]) => id);
    return {
      level: this.store.settings.learner?.level ?? "",
      catalog: catalogPromptList(),
      status: { mastered: ids("mastered"), learning: ids("learning"), due: ids("due") },
      background: await this.buddyBackground(taskId),
    };
  }

  private stageWordState() {
    return wordStageStateOf(
      () => this.store.entries,
      () => new Set(this.learner.placement()?.knownWords ?? [])
    );
  }

  // 規劃書 18: what the stage progress and the goal page read.
  stageProviders(): StageProviders {
    return {
      grammar: this.goalProviders().grammar,
      wordState: this.stageWordState(),
      senseState: (id) => senseStageState(this.learnerModel.senseStats(id)),
    };
  }

  // Grammar topic statuses right now (all 85).
  topicStatusMap() {
    return topicStatuses(GRAMMAR_TOPICS, this.grammar.attempts(), (id) => this.grammar.progress(id), new Date());
  }

  goalProviders(): GoalProviders {
    let cache: ReturnType<VocabTrackerPlugin["topicStatusMap"]> | null = null;
    const statusOf = (id: string) => (cache ??= this.topicStatusMap()).get(id) ?? "new";
    return {
      grammar: grammarGoalProvider({ statusOf, attempts: (id) => this.grammar.attempts(id) }),
      vocab: vocabGoalProvider(() => this.store.entries),
    };
  }

  // 我的目標's ＋ 加入 (規劃書 17 §2.11): like the 字族 flow — an existing
  // word is only liked (and gets the example if it has none); a new one is
  // created liked, with exam labels, the goal's example sentence and
  // `origin: goal:<id>`, then filled from the dictionary (the goal's
  // Chinese stays when the dictionary has none).
  private async addGoalWord(w: AddGoalWord, opts?: { quiet?: boolean }): Promise<VocabEntry | undefined> {
    const k = w.word.trim().toLowerCase();
    const existing = this.store.entries.find((e) => !e.deletedAt && e.word.trim().toLowerCase() === k);
    if (existing) {
      if (!existing.example && w.example) {
        existing.example = w.example;
        await this.store.touch(existing);
      }
      if (!existing.liked) await this.store.setLiked(existing, true);
      if (!opts?.quiet) new Notice(t("goal.vocab.added", { word: existing.word }));
      return existing;
    }
    const entry = this.newEntry(String(Date.now()), w.word.trim(), {
      level: this.examLabels(this.wordlists.match(w.word)?.tags ?? []).join(", "),
      example: w.example,
      definitionZh: w.zh,
      liked: true,
      origin: w.origin as VocabEntry["origin"],
    });
    await this.store.addEntry(entry);
    void this.enrichEntry(entry, { quiet: true });
    if (!opts?.quiet) new Notice(t("goal.vocab.added", { word: entry.word }));
    return entry;
  }

  goalModalDeps(): GoalModalDeps {
    return {
      goals: this.goals,
      topicTitle: (id) => topicById(id)?.title ?? id,
      topicStatus: (id) => this.topicStatusMap().get(id) ?? "new",
      routeTopics: (id) => {
        const w = routeOf(id);
        return w ? routeTopicIds(w.route) : [];
      },
    };
  }

  // The vocab entries of a goal's phrases that are in the list.
  goalWordIds(goalId: string): string[] {
    const g = this.goals.get(goalId);
    if (!g) return [];
    const vocab = vocabGoalProvider(() => this.store.entries);
    return vocabSkills(g)
      .map(({ skill }) => vocab.entryId(skill))
      .filter((x): x is string => !!x);
  }

  // Word page's 「來源：我的目標 › …」 (wordHeader).
  goalTitle(goalId: string): string | undefined {
    const g = this.goals?.get(goalId);
    return g ? g.title.zh || g.text : undefined;
  }

  // 寫寫看: opens the goal's newest writing note, or makes one.
  async openGoalWrite(goalId: string): Promise<void> {
    try {
      await this.loadLearner();
      const path = await this.goalWrite.openOrCreate(goalId);
      if (!path) return void new Notice(t("goal.write.noGoal"));
      await this.openNote(path);
    } catch (e) {
      console.error("Vocab Tracker: open writing note failed", e);
      new Notice(t("goal.write.openFailed"));
    }
  }

  // Shows a goal on the grammar map's 我的目標 tab.
  async openGoal(goalId: string): Promise<void> {
    this.goals.focus(goalId);
    await this.openEntryFile("grammar");
  }

  // Memoized: startup and the weekly report (its ready()) both wait on it.
  private learnerLoad: Promise<void> | null = null;
  private loadLearner(): Promise<void> {
    return (this.learnerLoad ??= this.loadLearnerOnce());
  }

  private async loadLearnerOnce(): Promise<void> {
    try {
      await Promise.all([this.grammar.ensureLoaded(), this.learner.ensureLoaded()]);
      this.learner.migrateFromGrammar(this.grammar.questions(), this.grammar.attempts());
      // 規劃書 15 §2.1: backfill the asks log from the discussions, once.
      await this.threads.ensureLoaded();
      this.learner.migrateAsksFromThreads(this.threads.allThreads(), (id) => this.ai.tasks.get(id)?.surface);
    } catch (e) {
      console.error("Vocab Tracker: couldn't load learner data", e);
    }
  }

  // Interface language: the user's setting, or Obsidian's language on "auto".
  applyLocale() {
    setLocale(resolveLocale(this.store.settings.ui.locale, obsidianLanguage()));
  }

  // Fires when the data.json on disk changed from outside this session —
  // sync (iCloud/Obsidian Sync/Git) pulling in another device's edits.
  // Merge instead of overwriting so neither side's changes get clobbered.
  async onExternalSettingsChange() {
    // reviews.json syncs alongside data.json but isn't what fires this
    // event; refresh it here too so the new-card cap sees the other
    // device's reviews without waiting for our next write.
    void this.srs.reloadLogs();
    void this.threads.reload();
    void this.learn.reload();
    void this.grammar.reload();
    void this.learner.reload();
    void this.noteImports.load();

    const disk = await this.storage.readShard<VocabData>("data");
    if (!disk) return;
    const wordlistsBefore = JSON.stringify(this.wordlistSettings());
    const aiBefore = this.store.settings.ai.enabled;

    const merged = merge(this.vocabData, disk);
    this.vocabData = merged;
    this.store.replace(merged);

    if (JSON.stringify(merged) !== JSON.stringify(disk)) {
      await this.storage.writeShard("data", merged);
    }

    // Not refreshSidebar(): that gates on the active file path to skip
    // redundant renders, but data actually changed here regardless of path.
    this.sidebarView()?.render();
    // Another device changed list colours / toggles / folder.
    if (JSON.stringify(this.wordlistSettings()) !== wordlistsBefore) void this.onWordlistsChanged("reload");
    // Another device switched AI on/off: the ✦ hover badges follow.
    if (this.store.settings.ai.enabled !== aiBefore) this.paragraphBadges.refresh();
  }

  // After 從備份還原: the store and the shard services already hold the
  // restored data (their events redrew the sidebar lists, chat panels and
  // vocab-* blocks); this redraws what isn't subscribed and re-exports the
  // notes of every record the restore changed.
  private afterRestore(changes: RestoreChanges) {
    this.renderSidebar();
    this.refreshExamStrip();
    this.rerenderReadingViews();
    this.paragraphBadges?.refresh();
    for (const id of changes.entryIds) this.exporter.wordChanged(id);
    for (const thread of changes.threads) this.exporter.threadChanged(thread);
    for (const family of changes.families) this.exporter.familyChanged(family);
    for (const item of changes.trivia) this.exporter.triviaItemChanged(item);
  }

  // ── Exam word lists ────────────────────────────────────────────

  wordlistSettings(): WordlistSettings {
    return resolveWordlistSettings(this.store.settings.wordlists);
  }

  async updateWordlistSettings(patch: Partial<WordlistSettings>) {
    await this.store.updateSettings((s) => (s.wordlists = { ...this.wordlistSettings(), ...patch }));
    await this.onWordlistsChanged("display");
  }

  // Sidebar chip: turn one list's underlines on/off. If underlining is off
  // altogether, a click means "show me this one", so it turns that on too.
  async toggleExamTag(tag: string) {
    const s = this.wordlistSettings();
    const on = s.highlight && tagEnabled(s, tag);
    await this.updateWordlistSettings({
      highlight: s.highlight || !on,
      tags: { ...s.tags, [tag]: { ...s.tags[tag], enabled: !on } },
    });
  }

  async onWordlistsChanged(change: "display" | "scan" | "reload") {
    // reload() emits "index-changed", which re-renders everything below.
    if (change === "reload") return this.wordlists.reload();
    if (change === "scan") this.wordlists.invalidateScans();
    this.rerenderReadingViews();
    this.refreshExamStrip();
  }

  // Scans a note in the background, then auto-imports its exam words.
  async scanNote(file: TFile) {
    if (file.extension !== "md" || this.wordlists.index.isEmpty) return;
    try {
      const result = await this.wordlists.scan(file.path, file.stat.mtime, () => this.app.vault.cachedRead(file));
      // Wave 7 Y (1006 #25): every scan — not just the first one — checks
      // for exam words the note has but the vocab list lost (deleted, or
      // never imported).
      if (this.wordlistSettings().autoImport) {
        await this.importExamWords(file, { result });
      }
    } catch (e) {
      console.error("Vocab Tracker: exam word scan failed", e);
    }
  }

  // Notes whose words shouldn't become vocab entries: the lists themselves
  // and the plugin's own folders (vocab-list, and the entry-file folder
  // with the word pages and .ai.md notes if it was moved elsewhere).
  private isImportable(path: string): boolean {
    const filesFolder = this.files?.paths().folder;
    return (
      !inFolder(path, this.wordlistSettings().folder) &&
      !inFolder(path, VOCAB_FOLDER) &&
      !(filesFolder && inFolder(path, filesFolder))
    );
  }

  // Exam labels for a word's list tags — enabled lists only ("TOEFL, IELTS").
  examLabels(tags: readonly string[]): string[] {
    const s = this.wordlistSettings();
    return tags.filter((tag) => tagEnabled(s, tag)).map(tagLabel);
  }

  // Adds every exam-list word in the note to the vocab list (level = its
  // exams, liked:false — 1006 #25), and adds the exam labels to words
  // already tracked. Runs on every scan now, so a word the user deleted
  // and the note still has gets re-added (under a new id, unliked) once
  // the 10 秒 undo window has passed — see EntryWordIndex / planImport.
  async importExamWords(file: TFile, opts: { result?: ScanResult } = {}) {
    if (!this.isImportable(file.path) || this.importing.has(file.path)) return;
    this.importing.add(file.path);
    try {
      const result =
        opts.result ??
        (await this.wordlists.scan(file.path, file.stat.mtime, () => this.app.vault.cachedRead(file)));
      const plan = planImport(result.hits, this.examWordIndex, (tags) => this.examLabels(tags), { now: Date.now() });

      const base = Date.now();
      const created = plan.create.map((w, i) =>
        this.newEntry(`${base}-${i}`, w.word, {
          level: w.level,
          example: w.example,
          source: { path: file.path, line: w.line },
          origin: "wordlist",
          liked: false,
        })
      );
      if (created.length) await this.store.addEntries(created);
      for (const r of plan.retag) r.entry.level = r.level;
      if (plan.retag.length) await this.store.touchMany(plan.retag.map((r) => r.entry));
      // 不再是 gate，只留做「最後匯入時間」紀錄。
      await this.noteImports.mark(file.path, nowIso());

      if (created.length || plan.retag.length) {
        new Notice(
          t("exam.import.done", { note: file.basename, added: created.length, tagged: plan.retag.length })
        );
        this.renderSidebar();
      }
      this.enqueueEnrich(created);
    } finally {
      this.importing.delete(file.path);
    }
  }

  // Fills in dictionary data one word at a time: auto-imported words, and
  // at startup every word still missing a definition.
  enqueueEnrich(entries: VocabEntry[]) {
    const queued = new Set(this.enrichQueue.map((e) => e.id));
    this.enrichQueue.push(...entries.filter((e) => !queued.has(e.id)));
    if (!this.enriching) void this.drainEnrichQueue();
  }

  private async drainEnrichQueue() {
    this.enriching = true;
    let done = 0;
    while (this.enrichQueue.length && !this.unloaded) {
      const entry = this.enrichQueue.shift()!;
      // Deleted, or filled in some other way while it waited.
      if (entriesMissingDefinition([entry]).length === 0) continue;
      await this.enrichEntry(entry, { quiet: true });
      // Re-render now and then rather than per word — a full sidebar
      // render resets anything half-typed in it.
      if (++done % 20 === 0) this.renderSidebar();
      await new Promise((r) => setTimeout(r, ENRICH_GAP_MS));
    }
    this.enriching = false;
    if (done) this.renderSidebar();
  }

  // 1010-2 A3: words looked up by an older version (long machine-translated
  // gloss, or a bare "plural of …" definition) are re-fetched once in the
  // background; refreshStaleDictionary leaves hand-edited fields alone.
  private async refreshStaleDictionaries() {
    let done = 0;
    for (const entry of entriesNeedingRefresh(this.store.entries)) {
      if (this.unloaded) return;
      if (await refreshStaleDictionary(entry, this.dictionary)) {
        await this.store.touch(entry);
        done++;
      }
      await new Promise((r) => setTimeout(r, ENRICH_GAP_MS));
    }
    if (done) this.renderSidebar();
  }

  renderSidebar() {
    this.sidebarView()?.render();
  }

  registerWordlistEvents() {
    // Re-read the lists when a file inside the list folder changes. Editing
    // a list fires modify on every keystroke-save, hence the debounce.
    const reload = debounce(() => void this.wordlists.reload(), 800, true);
    const inLists = (path: string) => inFolder(path, this.wordlistSettings().folder);
    const onChange = (file: TAbstractFile, oldPath?: string) => {
      if (inLists(file.path) || (oldPath && inLists(oldPath))) reload();
    };
    this.registerEvent(this.app.vault.on("create", (f) => onChange(f)));
    this.registerEvent(this.app.vault.on("delete", (f) => onChange(f)));
    this.registerEvent(this.app.vault.on("rename", (f, oldPath) => onChange(f, oldPath)));

    // The open note was edited: refresh its counts once typing settles.
    const rescanActive = debounce(() => this.refreshExamStrip(), 1500, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (inLists(f.path)) reload();
        else if (f.path === this.app.workspace.getActiveFile()?.path) rescanActive();
      })
    );

    this.wordlists.on("index-changed", () => {
      this.rerenderReadingViews();
      this.refreshExamStrip();
      // The note open at startup was opened before the lists loaded.
      const active = this.app.workspace.getActiveFile();
      if (active) void this.scanNote(active);
    });
    this.wordlists.on("scanned", ({ path }) => {
      if (path === this.app.workspace.getActiveFile()?.path) this.refreshExamStrip();
    });
  }

  // Re-runs post-processors so underlines follow the current lists/settings.
  // No settling: this also runs at startup (lists loaded), while Obsidian is
  // still restoring where the note was.
  rerenderReadingViews() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.previewMode) rerenderKeepingScroll(view, 0);
    }
  }

  // NoteReviewHost: the 挖空 switch.
  rerenderKeepingScroll(view: MarkdownView): void {
    rerenderKeepingScroll(view);
  }

  resetCloze(path: string): void {
    this.storyCloze.reset(path);
  }

  refreshExamStrip() {
    this.sidebarView()?.refreshExamStrip();
  }

  // The sidebar view if it's open and loaded — never opens it. A tab not
  // shown since startup is a DeferredView (Obsidian 1.7.2+) and gives null.
  sidebarView(): VocabSidebarView | null {
    const view = this.app.workspace.getLeavesOfType(VOCAB_VIEW_TYPE)[0]?.view;
    return view instanceof VocabSidebarView ? view : null;
  }

  // Finds or creates the sidebar leaf, without revealing it — iPhone's
  // sidebarOnPhone setting uses this to hang a "單字" tab off the native
  // right-swipe sidebar quietly at startup (規劃書 01 §2: revealing it on
  // iPhone would cover the article).
  async ensureSidebarLeaf(): Promise<WorkspaceLeaf> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VOCAB_VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false) ?? workspace.getLeaf("split");
      await leaf.setViewState({ type: VOCAB_VIEW_TYPE, active: true });
    }
    return leaf;
  }

  async activateSidebar(): Promise<WorkspaceLeaf> {
    const leaf = await this.ensureSidebarLeaf();
    // Obsidian 1.7.2+: a sidebar tab not shown since startup is a DeferredView
    // until revealed — without the await, leaf.view has no setWord/openWord.
    await this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  // A reading-view ✦ was clicked: that paragraph's discussion in the
  // sidebar (the bottom sheet on iPhone).
  async openParagraph(ref: SectionRef) {
    void this.reading.note(ref.path, ref.lineStart, "paragraph");
    await this.surfaces.openParagraph(ref);
  }

  // Live Preview hint's 「切換到閱讀模式」.
  async switchToReadingView() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return;
    await view.setState({ ...view.getState(), mode: "preview" }, { history: false });
  }

  async openVocabFile() {
    await this.ensureVocabFile();
    const file = this.app.vault.getAbstractFileByPath(VOCAB_FILE) as TFile;
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
  }

  openFlashcards() {
    return this.openEntryFile("flashcards");
  }

  // Opens an entry file (單字卡 / 字族樹 / 動詞用法 / 冷知識), creating it if
  // it's missing — never overwriting one that's there.
  // WordHeaderHost (09 §7.1): a strand part on a word page → Word DNA.md
  // with that morpheme selected (an already-open copy is reused).
  openMorpheme(morphemeId: string) {
    this.dnaFocus.focus(morphemeId);
    void this.openEntryFile("dna", "tab");
  }

  // 第十六波: Practice.md on the given tab (the hub reads the remembered tab;
  // a hub that's already open switches through PRACTICE_TAB_EVENT).
  async openPracticeTab(track: Track, where: "current" | "tab" = "current"): Promise<void> {
    if (typeof this.app.saveLocalStorage === "function") this.app.saveLocalStorage(PRACTICE_TAB_KEY, track);
    this.app.workspace.trigger(PRACTICE_TAB_EVENT, track);
    await this.openEntryFile("practice", where);
  }

  async openEntryFile(id: EntryFileId, where: "current" | "tab" = "current") {
    try {
      await this.openNote(await this.files.ensure(id), where);
    } catch (e) {
      console.error(`Vocab Tracker: couldn't open the ${id} entry file`, e);
      new Notice(t("wordPage.failed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }

  // The 「單字頁」 button: the word's page, created now if it has none.
  async openWordPage(entryId: string) {
    try {
      const entry = this.store.entries.find((e) => e.id === entryId);
      if (entry) this.returnNav.remember(entry);
      const path = await this.files.openWordPage(entryId);
      if (path) await this.openNote(path);
    } catch (e) {
      console.error("Vocab Tracker: couldn't open the word page", e);
      new Notice(t("wordPage.failed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }

  // "tab": a new tab, or the tab already showing the note.
  // Words sent with grammar-question requests: the 30 most recently saved,
  // none when 「出題時使用我的單字」 is off (settings.grammar.useMyWords).
  recentWords(): string[] {
    if (!resolveGrammarSettings(this.store.settings.grammar).useMyWords) return [];
    return knownWordList(this.store.entries, 30);
  }

  async openNote(path: string, where: "current" | "tab" = "current") {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const { workspace } = this.app;
    if (where === "tab") {
      const open = workspace
        .getLeavesOfType("markdown")
        .find((leaf) => leaf.view instanceof MarkdownView && leaf.view.file?.path === path);
      if (open) {
        workspace.setActiveLeaf(open, { focus: true });
        return;
      }
    }
    await workspace.getLeaf(where === "tab" ? "tab" : false).openFile(file);
  }

  // ── vocab-word block host (WordHeaderHost) ──────────────────────

  frontmatterOf(path: string): Record<string, unknown> | undefined {
    return this.app.metadataCache.getCache(path)?.frontmatter;
  }

  // 規劃書 19 step 7: the hearted words of a note — same "words of this note"
  // rule as NoteReviewPanels.eligibility() (computeNoteScope + words saved from it).
  async likedWordsOfNote(path: string): Promise<{ id: string; word: string }[]> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") return [];
    const text = await this.notes.read(path);
    const hits = (await this.wordlists.scan(path, file.stat.mtime, () => this.app.vault.cachedRead(file))).hits;
    const scope = computeNoteScope(this.store.entries, hits, text, this.wordlistSettings().inflections);
    for (const e of this.store.entries) if (!e.deletedAt && e.source?.path === path) scope.add(e.id);
    return this.store.entries.filter((e) => e.liked === true && !e.deletedAt && scope.has(e.id)).map((e) => ({ id: e.id, word: e.word }));
  }

  readNote(path: string): Promise<string | null> {
    return this.notes.read(path);
  }

  // 「複習這個字」: a one-word review in a modal — the 單字卡 card and
  // rating on just this word, due or not.
  reviewWord(entry: VocabEntry) {
    openWordReview(this, entry);
  }

  // 「查字典」 on a word page with no dictionary data yet (1010-2 A4).
  async enrich(entry: VocabEntry): Promise<void> {
    await this.enrichEntry(entry, { verbose: true });
  }

  // 字族樹 / 動詞用法 / 冷知識 chips of learned words: the word's card on
  // its data tab — the bottom sheet on iPhone, the sidebar elsewhere.
  async openWordCard(entry: VocabEntry) {
    await this.surfaces.openWordCard(entry.id, "data");
  }

  async ensureVocabFile() {
    // vocab-list/vocab-list.md → List.md by rename (links follow, content
    // untouched); skipped when List.md is already there.
    const [rename] = planEntryRenames(
      [{ id: "list", path: VOCAB_FILE_OLD }],
      (p) => !!this.app.vault.getAbstractFileByPath(p)
    );
    const old = rename ? this.app.vault.getAbstractFileByPath(rename[0]) : null;
    if (rename && old instanceof TFile) await this.app.fileManager.renameFile(old, rename[1]);

    if (this.app.vault.getAbstractFileByPath(VOCAB_FILE)) return;

    if (!this.app.vault.getAbstractFileByPath(VOCAB_FOLDER)) {
      await this.app.vault.createFolder(VOCAB_FOLDER);
    }

    // Migrate a pre-existing vault-root vocab-list.md into the folder
    // instead of leaving it orphaned next to a freshly created empty one.
    const legacy = this.app.vault.getAbstractFileByPath(VOCAB_FILE_LEGACY);
    if (legacy instanceof TFile) {
      await this.app.fileManager.renameFile(legacy, VOCAB_FILE);
      return;
    }

    await this.app.vault.create(
      VOCAB_FILE,
      "# List\n\n> Click a row to expand its details. Edit fields inline and they save automatically.\n\n```vocab-dashboard\n```\n"
    );
  }

  // ── Click any English word in reading mode ─────────────────────

  // What a tap does is the tap-action setting (規劃書 01 §3.2) — desktop
  // and mobile set separately: a menu, save at once, or open the card.
  handleReadingClick(evt: MouseEvent) {
    const target = evt.target;
    if (!(target instanceof HTMLElement)) return;

    const preview = target.closest(".markdown-preview-view, .markdown-rendered");
    if (!preview) {
      // Mobile opens notes in Live Preview, where tapping does nothing:
      // say so, once per session.
      this.livePreviewHint.maybeShow(target, () => !!this.getWordContext(evt.clientX, evt.clientY).word);
      return;
    }
    if (target.closest("a, mark, button, input, select, textarea, code, .internal-link, .external-link"))
      return;

    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return;

    const ctx = this.getWordContext(evt.clientX, evt.clientY);
    if (!ctx.word) return;
    const word = ctx.word;
    void this.noteReadingClick(word, ctx.sentence);

    const exists = this.store.entries.some(
      (e) => e.word.toLowerCase() === word.toLowerCase()
    );

    switch (planTap(tapActionFor(this.store.settings.ui, currentFormFactor()), exists)) {
      case "save":
        void this.quickSaveWord(word, ctx);
        return;
      case "show":
        void this.surfaces.revealWord(word, ctx);
        return;
      case "menu":
        // 1005 回饋 3: an open sidebar follows a tracked word (a menu tap never opens it).
        if (exists && wordSurface(currentFormFactor()) !== "sheet") this.sidebarView()?.locateWord(word);
        this.showWordMenu(evt, word, ctx, exists);
    }
  }

  // 1016 #6: a clicked word counts as reading interaction (not a plugin page).
  private isWordSaved(word: string): boolean {
    const w = word.trim().toLowerCase();
    return this.store.entries.some((e) => !e.deletedAt && e.word.trim().toLowerCase() === w);
  }

  private async noteReadingClick(word: string, sentence?: string): Promise<void> {
    this.learner.recordWordTouch({ word, kind: "lookup", saved: this.isWordSaved(word) });
    try {
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== "md") return;
      const content = await this.app.vault.read(file);
      const line = findSourceLine(content, word, sentence);
      await this.reading.note(file.path, line < 0 ? null : line, "word");
    } catch (e) {
      console.error("Vocab Tracker: couldn't record reading", e);
    }
  }

  showWordMenu(evt: MouseEvent, word: string, ctx: WordContext, exists: boolean) {
    const menu = new Menu();
    menu.addItem((item) => {
      item.setTitle(t(exists ? "mobile.menu.open" : "mobile.menu.add", { word }));
      item.setIcon(exists ? "book-open" : "plus");
      item.onClick(async () => {
        const added = await this.addWordToVocab(word, ctx);
        if (added) new Notice(t("mobile.menu.added", { word }));
      });
    });
    menu.showAtMouseEvent(evt);
  }

  // Tap action "save": no sidebar, no sheet — a Notice with 復原.
  async quickSaveWord(word: string, ctx: WordContext) {
    try {
      await quickSave(word, {
        add: async () => {
          const added = await this.addWordToVocab(word, ctx, { reveal: false });
          if (!added) return null;
          return this.store.entries.find((e) => e.word.toLowerCase() === word.toLowerCase()) ?? null;
        },
        remove: async (entry) => {
          await this.deleteEntry(entry);
          this.renderSidebar();
        },
        notify: (text, actions) => (actions?.length ? actionNotice(text, actions) : new Notice(text)),
      });
      this.renderSidebar();
      this.sidebarView()?.locateWord(word);
    } catch (e) {
      console.error("Vocab Tracker: couldn't save the word", e);
      new Notice(t("wordPage.failed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }

  getWordContext(x: number, y: number): WordContext {
    let node: Node | null = null;
    let offset = 0;

    if ((document as any).caretPositionFromPoint) {
      const cp = (document as any).caretPositionFromPoint(x, y);
      if (cp) {
        node = cp.offsetNode;
        offset = cp.offset;
      }
    } else if ((document as any).caretRangeFromPoint) {
      const r = (document as any).caretRangeFromPoint(x, y);
      if (r) {
        node = r.startContainer;
        offset = r.startOffset;
      }
    }

    if (!node || node.nodeType !== Node.TEXT_NODE) return { word: "", sentence: "" };

    const text = node.textContent || "";
    const isWordChar = (c: string | undefined) => c !== undefined && /[A-Za-z'\-]/.test(c);

    let start = offset;
    let end = offset;
    while (start > 0 && isWordChar(text[start - 1])) start--;
    while (end < text.length && isWordChar(text[end])) end++;

    const word = text.slice(start, end).replace(/^[-']+|[-']+$/g, "");
    if (!/^[A-Za-z][A-Za-z'\-]*$/.test(word)) return { word: "", sentence: "" };

    // An underlined exam word is its own text node (a span), so the
    // sentence has to come from the enclosing block's full text.
    const examSpan = node.parentElement?.closest(`.${EXAM_WORD_CLS}`);
    const block = examSpan?.closest("p, li, blockquote, td, th, h1, h2, h3, h4, h5, h6");
    if (examSpan && block) {
      const range = document.createRange();
      range.setStart(block, 0);
      range.setEnd(node, start);
      const before = range.toString().length;
      const blockText = block.textContent || "";
      return { word, sentence: extractSentence(blockText, before, before + (end - start), null) };
    }

    const sentence = extractSentence(text, start, end, node);
    return { word, sentence };
  }

  // `reveal` (default): show the word afterwards — sidebar, or the bottom
  // sheet on iPhone. Quick save and the sheet's own 「加入」 pass false.
  // `enrich: false`: the caller already has the dictionary data (a preview
  // card, 1009-2 #1) — don't fetch it a second time.
  async addWordToVocab(word: string, ctx: Partial<WordContext> = {}, opts: { reveal?: boolean; enrich?: boolean } = {}): Promise<boolean> {
    const existing = this.store.entries.find(
      (e) => e.word.toLowerCase() === word.toLowerCase()
    );

    let source: VocabSource | null = null;
    const file = this.app.workspace.getActiveFile();
    if (file && file.extension === "md") {
      const content = await this.app.vault.read(file);
      const line = findSourceLine(content, word, ctx.sentence);
      source = { path: file.path, line: line < 0 ? 0 : line };
      void this.reading.note(file.path, line < 0 ? null : line, "add");

      // Highlight the word in the note so it stays visible
      const updated = wrapOutsideCode(content, buildWordRe(word));
      if (updated !== content) await this.app.vault.modify(file, updated);
    }

    const labels = this.examLabels(this.wordlists.match(word)?.tags ?? []);

    if (!existing) {
      const entry = this.newEntry(String(Date.now()), word, {
        level: labels.join(", "),
        example: ctx.sentence || "",
        source,
        liked: true, // 1006-2 #1：手動加字＝自動 like
      });
      await this.store.addEntry(entry);
      if (opts.enrich !== false) this.enrichEntry(entry);
    } else {
      const before = JSON.stringify([existing.source, existing.example, existing.level]);
      if (!existing.source && source) existing.source = source;
      if (!existing.example && ctx.sentence) existing.example = ctx.sentence;
      existing.level = mergeLevel(existing.level, labels);
      // Only a real change counts: the sidebar orders words by updatedAt (1005 回饋 1).
      if (JSON.stringify([existing.source, existing.example, existing.level]) !== before) await this.store.touch(existing);
      if (!existing.liked) await this.store.setLiked(existing, true); // 1006-2 #1
    }

    if (opts.reveal !== false) await this.surfaces.revealWord(word, ctx);
    return existing == null;
  }

  newEntry(id: string, word: string, fields: Partial<VocabEntry>): VocabEntry {
    return {
      id,
      word,
      level: "",
      synonyms: "",
      antonyms: "",
      example: "",
      definition: "",
      definitionZh: "",
      phonetic: "",
      partOfSpeech: "",
      grammar: "",
      source: null,
      added: nowStamp(),
      lastReviewed: nowStamp(),
      reviews: 0,
      ...fields,
    };
  }

  // 1030 #3: this word's 語境意思 in the note in front (null: none, or the
  // note is still being read — NoteGlossCache.onReady fires when it is).
  glossInActiveNote(word: string): NoteGloss | undefined {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") return undefined;
    const map = this.noteGlosses.get(file.path, file.stat.mtime);
    return map ? glossOf(map, word) : undefined;
  }

  async jumpToSource(entry: VocabEntry) {
    if (!entry.source || !entry.source.path) return;
    const file = this.app.vault.getAbstractFileByPath(entry.source.path) as TFile;
    if (!file) {
      new Notice("Source note not found: " + entry.source.path);
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file, { eState: { line: entry.source.line } });
    // 1030 #5：出處被標題收起來時，打開它並高亮這個字。
    await this.locator.flash(entry, { line: entry.source.line });
  }

  // ── Auto-fetch dictionary data (Wiktionary, falls back to Datamuse) ──

  // `quiet` (background queue): no notice on failure, no sidebar render.
  async enrichEntry(entry: VocabEntry, opts: { verbose?: boolean; quiet?: boolean } = {}) {
    try {
      const data = await this.dictionary.fetchDictionary(entry.word);

      if (!entry.phonetic) entry.phonetic = data.phonetic;
      if (!entry.audio) entry.audio = data.audio;
      if (!entry.partOfSpeech) entry.partOfSpeech = data.partOfSpeech;
      if (!entry.definition) entry.definition = data.definition;
      if (!entry.definitionZh) entry.definitionZh = data.definitionZh;
      if (!entry.formOf) entry.formOf = data.formOf ?? "";
      if (entry.sensesZh === undefined) entry.sensesZh = data.sensesZh ?? "";
      if (!entry.synonyms) entry.synonyms = data.synonyms.join(", ");
      if (!entry.antonyms) entry.antonyms = data.antonyms.join(", ");
      await this.store.touch(entry);

      if (opts.quiet) return;
      this.renderSidebar();
      if (opts.verbose) new Notice(`Vocab Tracker: fetched "${entry.word}"`);
    } catch (e: any) {
      console.error("Vocab Tracker: dictionary fetch failed", e);
      const kind = dictionaryErrorKind(e);
      if (kind === "network") this.unreachable.add(entry.id);
      if (opts.quiet) return;
      new Notice(t(`dictionary.error.${kind}`, { word: entry.word }), kind === "network" ? 8000 : undefined);
    }
  }

  // See `unreachable`. At most every NETWORK_RETRY_GAP_MS: iPhone fires
  // visibilitychange on every app switch.
  retryUnreachable() {
    if (!this.unreachable.size || Date.now() - this.lastNetworkRetry < NETWORK_RETRY_GAP_MS) return;
    this.lastNetworkRetry = Date.now();
    const ids = this.unreachable;
    this.unreachable = new Set();
    this.enqueueEnrich(entriesMissingDefinition(this.store.entries.filter((e) => ids.has(e.id))));
  }

  refreshSidebar() {
    const view = this.sidebarView() as any;
    if (!view) return;
    const path = this.app.workspace.getActiveFile()?.path || "";
    if (view._lastFilePath === path) return;
    view._lastFilePath = path;
    view.render();
  }

  // ── Delete a tracked word and remove its ==highlight== ─────────

  async deleteEntry(entry: VocabEntry) {
    await this.store.deleteEntry(entry.id);
    if (entry.source && entry.source.path) {
      await this.unhighlightWord(entry.word, entry.source.path);
    }
  }

  // Every delete entry point (WordRow.ts's remove()) calls this instead of
  // deleteEntry directly: shows what the word is linked to (families,
  // saved trivia, verb favorite, word page, discussion), and only deletes
  // — then unlinks those — once the learner confirms. Resolves to whether
  // it was actually deleted, so the caller knows whether to refresh.
  async confirmDeleteEntry(entry: VocabEntry): Promise<boolean> {
    await Promise.all([this.learn.ensureLoaded(), this.threads.ensureLoaded()]);
    const impact = this.linkage.impact(entry.id, entry.word);
    return new Promise<boolean>((resolve) => {
      new DeleteEntryModal(this.app, entry.word, impact, (result) => {
        if (!result) {
          resolve(false);
          return;
        }
        void this.deleteEntryConfirmed(entry, result).then(() => resolve(true));
      }).open();
    });
  }

  private async deleteEntryConfirmed(entry: VocabEntry, result: DeleteEntryResult): Promise<void> {
    await this.deleteEntry(entry);
    this.linkage.unlink(entry.id);
    if (result.trashWordPage) {
      const path = this.exporter.wordPagePath(entry.id, entry.word);
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file) await this.app.fileManager.trashFile(file);
    }
  }

  // See the "create" listener in onload (services/anchors/restoreArticle.ts).
  // `onlyLost`: a note that has been there a while — touch only what was
  // lost wholesale (lostParts).
  async restoreArticle(file: TFile, onlyLost = false) {
    try {
      await this.threads.ensureLoaded();
      let anchors: RestoreAnchor[] = this.threads
        .paragraphThreads(file.path)
        .flatMap((th) => (th.anchor.kind === "paragraph" ? [th.anchor] : []));
      let words = this.store.entries.filter((e) => !e.deletedAt && e.source?.path === file.path).map((e) => e.word);
      if (!anchors.some((a) => a.blockId) && !words.length) return;
      let result: { rebound: number; highlighted: number } = { rebound: 0, highlighted: 0 };
      await this.app.vault.process(file, (content) => {
        if (onlyLost) ({ anchors, words } = lostParts(content, anchors, words));
        const r = restoreArticle(content, anchors, words);
        result = r;
        return r.content;
      });
      if (result.rebound || result.highlighted) {
        new Notice(t("article.restored", { threads: result.rebound, words: result.highlighted }));
      }
    } catch (e) {
      console.error("Vocab Tracker: couldn't restore the article's anchors", e);
    }
  }

  // Notes loaded again before restoreArticle existed (1017): once per
  // start, every note a discussion or a saved word points at.
  async restoreLostArticles() {
    await this.threads.ensureLoaded();
    const paths = new Set<string>();
    for (const th of this.threads.paragraphThreads()) if (th.anchor.kind === "paragraph" && th.anchor.blockId) paths.add(th.anchor.path);
    for (const e of this.store.entries) if (!e.deletedAt && e.source?.path) paths.add(e.source.path);
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile && file.extension === "md") await this.restoreArticle(file, true);
    }
  }

  async unhighlightWord(word: string, path: string) {
    const file = this.app.vault.getAbstractFileByPath(path) as TFile;
    if (!file || file.extension !== "md") return;
    const re = new RegExp(`==(${escapeRe(word)})==`, "gi");
    const content = await this.app.vault.read(file);
    const updated = replaceOutsideCode(content, re, "$1");
    if (updated !== content) await this.app.vault.modify(file, updated);
  }

  // ── Mark click handler ─────────────────────────────────────────

  processMarks(el: HTMLElement, _ctx: MarkdownPostProcessorContext) {
    el.querySelectorAll<HTMLElement>("mark").forEach((mark) => this.bindMark(mark));
  }

  private bindMark(mark: HTMLElement): void {
    // A saved-word highlight carries the saved form ("analyze" for "analyzed").
    const word = mark.dataset.vtWord ?? mark.textContent?.trim() ?? "";
    if (!word) return;
    mark.addClass("vt-tracked-mark");
    // aria-label, not title: no hover on touch screens (規劃書 01 §2).
    mark.setAttr("aria-label", t("mobile.mark.label", { word }));
    mark.addEventListener("click", () => void this.surfaces.revealWord(word));
  }

  private underlineExamWords(el: HTMLElement): void {
    const lookup = this.wordlists.highlightLookup();
    if (!lookup) return;
    const s = this.wordlistSettings();
    highlightExamWords(el, lookup, (tag) => tagColor(s, tag));
  }
}
