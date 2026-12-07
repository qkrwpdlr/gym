// ============ gym v4 — 비-UI 로직 (index.html 포팅) ============
// 원본의 localStorage 단일 진실원본 방식을 그대로 따른다. React 레이어는
// 변경 후 rev 카운터를 bump 해 화면이 storage 를 다시 읽게 한다 (원본의 render() 와 동일).

import recoveryData from './recovery.json'
import routineData from './routine.json'
import type {
  FlatSet,
  Override,
  Program,
  RecoveryPhase,
  RecoveryPlan,
  RecoveryState,
  Routine,
  SessionLog,
  SetEntry,
  WorkoutDay,
  WorkoutSection,
} from './types'

// ============ CONSTANTS ============
export const V4 = 'gym-v4-'
export const TIMER_KEY = 'gym-v4-timer'
export const LOG_INDEX_KEY = 'gym-v4-log-index'
export const DEFAULT_ACCENT = '#ff2d2d'
export const PROGRAM_KEY = V4 + 'program'
export const PROGRAM_ARCHIVE_KEY = V4 + 'program-archive'
export const RECOVERY_KEY = V4 + 'recovery'
const PERSONAL_ROUTINE_ID = 'routine:powerbuilding-2026-12-07'
const PREVIOUS_ROUTINE_ID = 'routine:powerbuilding-2026-11-30'
const RESTORED_TUESDAY_ID = 'routine:powerbuilding-2026-12-01-tuesday'
const PERSONAL_ROUTINE_IDS: ReadonlySet<string | null> = new Set([PERSONAL_ROUTINE_ID, PREVIOUS_ROUTINE_ID, RESTORED_TUESDAY_ID])
const PERSONAL_ROUTINE_MIGRATION_KEY = V4 + 'routine-powerbuilding-2026-11-30'

export const MIGRATED_KEY = V4 + 'migrated'
// 지금은 없어진 기능(코치 서버 설정, iOS 로그인, AI 전송 동의, 온보딩)이 남긴 키. 앱이 뜰 때 지운다.
const LEGACY_KEYS = ['server-url', 'api-token', 'login-skipped', 'ai-consent', 'onboarded'].map((k) => V4 + k)
// 예전 온보딩이 걸던 템플릿 블록. 이 앱은 routine.json(개인 루틴)이 기본이라, 이 블록이 걸려 있으면 내린다.
const TEMPLATE_PROGRAM_NAMES = new Set(['초보 전신 주 3회', '상하체 분할 주 4회', '파워빌딩 주 5회'])
// 이 기기에서만 의미가 있거나 민감한 키. 내보내기에 넣지 않고, 파일에 있어도 가져오지 않는다.
// 타이머는 이 기기에서 돌던 세션 시각이라 다른 기기로 옮기면 엉뚱한 휴식 알림이 뜬다.
export const DEVICE_ONLY_KEYS: ReadonlySet<string> = new Set([
  TIMER_KEY,
  MIGRATED_KEY,
  PERSONAL_ROUTINE_MIGRATION_KEY,
  ...LEGACY_KEYS,
])
export const RPE_VALUES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10]

export const ROUTINE = routineData as Routine
const days = Object.keys(ROUTINE) // ['day1', ..., 'dayN'] — slot N = days[N-1]

// ============ MIGRATION (v3 → v4) ============
// 기존 체크 상태는 날짜 정보가 없는 휘발성 데이터라 승계하지 않고 폐기한다.
export function migrateV3() {
  LEGACY_KEYS.forEach((k) => localStorage.removeItem(k))
  const p = activeProgram()
  if (p && TEMPLATE_PROGRAM_NAMES.has(p.name)) clearProgram()
  // 이 배포에서 한 번만 햄스트링 회복을 종료한다. 이후에는 설정에서 다시 켤 수 있다.
  if (!localStorage.getItem(PERSONAL_ROUTINE_MIGRATION_KEY)) {
    if (activeRecovery()) endRecovery()
    localStorage.removeItem(TIMER_KEY)
    localStorage.setItem(PERSONAL_ROUTINE_MIGRATION_KEY, '1')
  }
  if (localStorage.getItem(MIGRATED_KEY)) return
  try {
    days.forEach((d) => localStorage.removeItem('gym-v3-' + d + '-checks'))
    localStorage.removeItem('gym-v3-last-day')
    localStorage.removeItem('gym-v3-timer')
    localStorage.setItem(MIGRATED_KEY, '1')
  } catch {
    /* ignore */
  }
}

// ============ HELPERS ============
export function todayStr(): string {
  const d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

export function parseNum(str: unknown): number | null {
  const m = String(str ?? '').match(/\d+(\.\d+)?/)
  return m ? parseFloat(m[0]) : null
}

export function fmtNum(n: number | null | undefined): string {
  return n === null || n === undefined || isNaN(n) ? '' : String(Math.round(n * 100) / 100)
}

export function lsGet<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) as string)
    return v === null || v === undefined ? fallback : (v as T)
  } catch {
    return fallback
  }
}

export function lsSet(key: string, val: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(val))
  } catch {
    /* ignore */
  }
}

export function countTotalSets(day: WorkoutDay): number {
  return day.sections.reduce((acc, s) => acc + s.sets.length, 0)
}

export function mixColor(hex: string, mixWith: string, amount: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.substring(0, 2), 16)
  const g = parseInt(h.substring(2, 4), 16)
  const b = parseInt(h.substring(4, 6), 16)
  const m = mixWith.replace('#', '')
  const mr = parseInt(m.substring(0, 2) || '00', 16)
  const mg = parseInt(m.substring(2, 4) || '00', 16)
  const mb = parseInt(m.substring(4, 6) || '00', 16)
  const nr = Math.round(r * (1 - amount) + mr * amount)
  const ng = Math.round(g * (1 - amount) + mg * amount)
  const nb = Math.round(b * (1 - amount) + mb * amount)
  return '#' + [nr, ng, nb].map((x) => x.toString(16).padStart(2, '0')).join('')
}

export function formatRestShort(sec: number): string {
  if (sec < 60) return sec + '초'
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s === 0 ? m + '분' : `${m}분 ${s}초`
}

/// '5' → '5회', '10–12' → '10–12회'. 'AMRAP' 같은 글자는 그대로 둔다.
export function repsText(reps: string): string {
  return /^[\d\s–~-]+$/.test(reps) ? reps + '회' : reps
}

/// 숫자 무게인지. 'BAR'·'BW'·'HEAVY'·'LIGHT' 같은 글자 무게에는 단위를 붙이지 않는다 ('BARkg'가 되지 않게).
export function isNumericWeight(weight: string): boolean {
  return !isNaN(parseFloat(weight))
}

/// 무게와 단위. 글자 무게는 단위 없이 그대로.
export function weightText(set: { weight: string; unit: string }): string {
  return set.weight + (isNumericWeight(set.weight) ? set.unit || '' : '')
}

/// 무게와 횟수를 한 줄로. 맨몸 세트는 횟수만.
export function loadText(set: { weight: string; unit: string; reps: string }): string {
  return set.weight ? `${weightText(set)} × ${set.reps}` : repsText(set.reps)
}

const WEEKDAY_KR: Record<string, string> = { SUN: '일', MON: '월', TUE: '화', WED: '수', THU: '목', FRI: '금', SAT: '토' }

/// 루틴 데이터의 'MON' 같은 요일 코드를 '월'로 바꾼다. 요일이 아닌 값('ALT' 같은 대체 루틴 표시)은 빈 문자열.
export function weekdayKr(code?: string | null): string {
  if (!code) return ''
  return WEEKDAY_KR[code.toUpperCase()] || ''
}

/// day 칩·목록에 붙일 짧은 이름표. 요일이 정해진 day는 '월', 이름표(chip)가 붙은 대체 루틴은 '대체'.
export function dayLabel(d: Pick<WorkoutDay, 'day' | 'chip' | 'wd'>): string {
  return weekdayKr(d.day) || d.wd || (d.chip ? '대체' : '')
}

/// '주 5회' 또는 '주 5회 + 대체 1일'. 이름표가 붙은 대체 루틴은 주간 횟수에 세지 않는다.
export function frequencyText(defs: Pick<WorkoutDay, 'chip'>[]): string {
  const regular = defs.filter((d) => !d.chip).length
  const alt = defs.length - regular
  return `주 ${regular}회${alt ? ` + 대체 ${alt}일` : ''}`
}

/// 'YYYY-MM-DD' → '9월 26일 (토)'
export function formatDateKr(date: string, withWeekday = true): string {
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return date
  const label = `${m}월 ${d}일`
  if (!withWeekday) return label
  return `${label} (${'일월화수목금토'[new Date(y, m - 1, d).getDay()]})`
}

export function formatTime(s: number): string {
  const m = Math.floor(s / 60)
  const ss = s % 60
  return `${m}:${ss.toString().padStart(2, '0')}`
}

export function buildFlatSets(day: WorkoutDay): FlatSet[] {
  const flat: FlatSet[] = []
  day.sections.forEach((section, sIdx) => {
    section.sets.forEach((set, setIdx) => {
      flat.push({ sIdx, setIdx, section, set })
    })
  })
  return flat
}

// ============ SESSION LOG (날짜 키 운동일지) ============
export function logKey(date: string) {
  return V4 + 'log-' + date
}

export function loadLogByDate(date: string): SessionLog | null {
  return lsGet<SessionLog | null>(logKey(date), null)
}

export function saveLog(log: SessionLog, touch = true) {
  if (touch) log.endedAt = new Date().toISOString()
  lsSet(logKey(log.date), log)
  if (log.date < todayStr()) invalidatePastLogs()
  const index = lsGet<string[]>(LOG_INDEX_KEY, [])
  if (!index.includes(log.date)) {
    index.push(log.date)
    index.sort()
    lsSet(LOG_INDEX_KEY, index)
  }
}

export function deleteLog(date: string) {
  localStorage.removeItem(logKey(date))
  invalidatePastLogs()
  lsSet(
    LOG_INDEX_KEY,
    lsGet<string[]>(LOG_INDEX_KEY, []).filter((d) => d !== date),
  )
}

function newLog(slot: number): SessionLog {
  const day = dayFor(slot)
  const rec = activeRecovery()
  const p = rec ? null : activeProgram()
  const ovr = todayOverrideFor(slot)
  return {
    schemaVersion: 1,
    date: todayStr(),
    programId: rec ? recoveryLogId(rec.state) : p ? p.id ?? null : personalRoutineId(slot),
    week: p ? currentWeek(p) : null,
    daySlot: slot,
    dayTitle: day.title,
    color: day.color || DEFAULT_ACCENT,
    totalSets: countTotalSets(day),
    startedAt: new Date().toISOString(),
    endedAt: null,
    note: null,
    adjusted: ovr ? ovr.changes.join(', ').slice(0, 300) : null,
    sets: [],
  }
}

// 화요일은 12-01에 먼저 복원돼 구성이 같으므로 그때의 ID를 이어 쓴다.
function personalRoutineId(slot: number): string {
  return slot === 2 ? RESTORED_TUESDAY_ID : PERSONAL_ROUTINE_ID
}

// 이전 루틴의 세트 위치로 저장된 타이머를 새 운동에 붙이지 않는다.
export function workoutTimerVersion(slot: number): string | undefined {
  return !activeRecovery() && !activeProgram() ? personalRoutineId(slot) : undefined
}

// 앱은 날짜당 한 세션을 저장한다. 루틴이 바뀐 날에는 좌표가 다른 기존 기록을 보호한다.
function sharesRoutineWithToday(log: SessionLog): boolean {
  const usePersonalRoutine = !activeRecovery() && !activeProgram()
  if (usePersonalRoutine) return log.programId === personalRoutineId(log.daySlot)
  return !PERSONAL_ROUTINE_IDS.has(log.programId)
}

export function hasPreviousRoutineLogToday(): boolean {
  const log = loadLogByDate(todayStr())
  return !!log && !sharesRoutineWithToday(log)
}

// 오늘 로그 보장. 다른 day 세션이 진행 중이면 confirm 후 교체. 취소 시 null.
// 새 로그는 저장하지 않고 반환만 한다 — 실제 저장은 첫 기록(recordSet/메모) 시점.
export function ensureTodayLog(slot: number): SessionLog | null {
  const log = loadLogByDate(todayStr())
  if (log && !sharesRoutineWithToday(log)) return null
  if (log && log.daySlot === slot) return log
  if (log) {
    if (
      !confirm(
        '오늘은 이미 DAY ' +
          log.daySlot +
          ' · ' +
          log.dayTitle +
          ' 기록이 있어요.\nDAY ' +
          slot +
          '로 바꾸면 기존 기록은 지워져요. 바꿀까요?',
      )
    )
      return null
    deleteLog(log.date)
  }
  return newLog(slot)
}

export function getEntry(log: SessionLog | null, s: number, i: number): SetEntry | null {
  return (log && log.sets.find((en) => en.s === s && en.i === i)) || null
}

export type SetPatchInput = Partial<Pick<SetEntry, 'done' | 'skipped' | 'actualW' | 'actualR' | 'rpe'>>

// 세트 상태 기록. patch: { done, skipped, actualW, actualR, rpe }
export function recordSet(slot: number, s: number, i: number, patch: SetPatchInput): SessionLog | null {
  const log = ensureTodayLog(slot)
  if (!log) return null
  const day = dayFor(slot)
  const section = day.sections[s]
  const set = section.sets[i]
  let entry = getEntry(log, s, i)
  if (!entry) {
    entry = {
      s,
      i,
      sec: section.title,
      name: set.name,
      label: set.label,
      unit: set.unit || '',
      targetW: set.weight || '',
      targetR: set.reps || '',
      actualW: null,
      actualR: null,
      done: false,
      skipped: false,
      rpe: null,
    }
    log.sets.push(entry)
  }
  Object.assign(entry, patch)
  if (!entry.done && !entry.skipped) {
    log.sets = log.sets.filter((en) => en !== entry) // 체크 해제 → 엔트리 제거
  }
  if (!log.sets.length && !log.note) {
    deleteLog(log.date)
    return log
  }
  saveLog(log)
  return log
}

export function logDoneCount(log: SessionLog | null): number {
  return log ? log.sets.filter((en) => en.done).length : 0
}

// skipped 의미론: 진행상 통과로 치되 done 집계에서는 제외.
export function logFinishedCount(log: SessionLog | null): number {
  return log ? log.sets.filter((en) => en.done || en.skipped).length : 0
}
export function isLogComplete(log: SessionLog | null): boolean {
  return !!log && log.totalSets > 0 && logFinishedCount(log) >= log.totalSets
}

export function todayLogFor(slot: number): SessionLog | null {
  const log = loadLogByDate(todayStr())
  return log && log.daySlot === slot && sharesRoutineWithToday(log) ? log : null
}

// 이번 주(월~일)에 세션 로그가 있는 slot 집합
export function weekDoneSlots(): Set<number> {
  const now = new Date()
  const mon = new Date(now)
  mon.setDate(now.getDate() - ((now.getDay() + 6) % 7)) // 이번 주 월요일
  const monStr = mon.getFullYear() + '-' + String(mon.getMonth() + 1).padStart(2, '0') + '-' + String(mon.getDate()).padStart(2, '0')
  const slots = new Set<number>()
  lsGet<string[]>(LOG_INDEX_KEY, []).forEach((d) => {
    if (d >= monStr && d <= todayStr()) {
      const l = loadLogByDate(d)
      if (l && l.sets.length && inCurrentContext(l)) slots.add(l.daySlot)
    }
  })
  return slots
}

// ============ RECOVERY (부상 회복 루틴) ============
// 회복 루틴이 걸려 있으면 블록·기본 루틴보다 먼저 쓰인다. 주간이 아니라 단계로 넘어가고,
// 단계 안의 day는 요일 없이 순서대로 돌아간다. 원래 루틴(routine.json)은 그대로 두었다가 회복을 끝내면 다시 쓴다.
export const RECOVERY = recoveryData as RecoveryPlan

export function recoveryState(): RecoveryState | null {
  const s = lsGet<RecoveryState | null>(RECOVERY_KEY, null)
  return s && s.planId === RECOVERY.id ? s : null
}

export function activeRecovery(): { plan: RecoveryPlan; state: RecoveryState; phase: RecoveryPhase } | null {
  const state = recoveryState()
  if (!state || state.ended) return null
  const idx = Math.max(0, Math.min(state.phase, RECOVERY.phases.length - 1))
  return { plan: RECOVERY, state: { ...state, phase: idx }, phase: RECOVERY.phases[idx] }
}

/// 회복 중 기록의 programId. 단계별로 따로 남겨 기록 화면에서 어느 단계였는지 보이게 한다.
export function recoveryLogId(state: RecoveryState): string {
  return `recovery:${state.planId}:${state.phase + 1}`
}

const isRecoveryLog = (l: SessionLog) => !!l.programId && l.programId.startsWith('recovery:')

/// 지금 쓰는 루틴(회복 단계 또는 일반 루틴)에서 남긴 기록인지.
function inCurrentContext(l: SessionLog): boolean {
  const rec = activeRecovery()
  if (rec) return l.programId === recoveryLogId(rec.state)
  const p = activeProgram()
  if (p) return l.programId === (p.id ?? null)
  return PERSONAL_ROUTINE_IDS.has(l.programId)
}

export function startRecovery() {
  lsSet(RECOVERY_KEY, { planId: RECOVERY.id, phase: 0, startedOn: todayStr(), phaseStartedOn: todayStr(), ended: null } satisfies RecoveryState)
}

export function setRecoveryPhase(phase: number) {
  const s = recoveryState()
  if (!s) return
  const next = Math.max(0, Math.min(phase, RECOVERY.phases.length - 1))
  lsSet(RECOVERY_KEY, { ...s, phase: next, phaseStartedOn: todayStr(), ended: null })
}

export function endRecovery() {
  const s = recoveryState()
  lsSet(RECOVERY_KEY, { ...(s || { planId: RECOVERY.id, phase: 0, startedOn: todayStr(), phaseStartedOn: todayStr() }), ended: todayStr() })
}

/// 회복 중 오늘 할 day: 오늘 기록 → 이 단계의 마지막 기록 다음 순서 → 첫 day.
function recoveryDefaultSlot(): number {
  const rec = activeRecovery()!
  const n = rec.phase.days.length
  const id = recoveryLogId(rec.state)
  const last = allPastLogs().filter((l) => l.programId === id).pop()
  return last ? (last.daySlot % n) + 1 : 1
}

// ============ PROGRAM (블록 프로그램) ============
export function activeProgram(): Program | null {
  return lsGet<Program | null>(PROGRAM_KEY, null)
}

export function currentWeek(p: Program): number {
  const start = new Date(p.startDate + 'T00:00:00')
  const diff = Math.floor((+new Date(todayStr() + 'T00:00:00') - +start) / 86400000)
  if (diff < 0) return 1
  return Math.min(p.weeks, Math.floor(diff / 7) + 1)
}

// ============ 원판 단위 ============
// 바벨 무게를 바꿀 수 있는 최소 폭(kg) = 가장 작은 원판 × 2. 2.5kg 원판이 가장 작은 헬스장이면 5kg.
export const PLATE_STEP_KEY = V4 + 'plate-step'

export function plateStep(): number {
  return lsGet<number>(PLATE_STEP_KEY, 5) === 2.5 ? 2.5 : 5
}

export function setPlateStep(step: number) {
  lsSet(PLATE_STEP_KEY, step === 2.5 ? 2.5 : 5)
}

export function roundPlate(n: number): number {
  const step = plateStep()
  return Math.round(n / step) * step
}

// 디로드처럼 줄이는 계산은 아래 단위로 내린다 (반올림하면 오히려 무거워질 수 있다).
function floorPlate(n: number): number {
  const step = plateStep()
  return Math.floor(n / step + 1e-9) * step
}

/// 주차 적용된 day 계산: progression(linear_kg) + 디로드.
/// earned(섹션 인덱스 → 쌓인 kg)를 주면 그 값을, 없으면 "매주 성공했다고 치고" perWeek × (week − 1)을 쓴다.
/// 쌓인 kg은 원판 단위가 다 찼을 때만 무게에 반영된다 (1.25kg씩 쌓여도 5kg가 모여야 오른다).
export function materializeDay(p: Program, week: number, slot: number, earned?: Record<number, number>): WorkoutDay {
  const day: WorkoutDay = JSON.parse(JSON.stringify(p.days[slot - 1]))
  const step = plateStep()
  ;(p.progression || []).forEach((rule) => {
    if (rule.dayIdx !== slot - 1) return
    const sec = day.sections[rule.sectionIdx]
    if (!sec) return
    const gained = earned ? earned[rule.sectionIdx] || 0 : (rule.perWeek || 0) * (week - 1)
    const add = Math.floor(gained / step + 1e-9) * step
    sec.sets.forEach((set) => {
      const base = parseFloat(set.weight)
      if (!isNaN(base)) set.weight = String(roundPlate(base) + add)
    })
  })
  const dl = p.deload
  if (dl && week === dl.week) {
    day.sections.forEach((sec) => {
      sec.sets.forEach((set) => {
        const w = parseFloat(set.weight)
        if (!isNaN(w)) set.weight = String(floorPlate(w * (dl.weightFactor || 0.85)))
      })
      const drop = Math.min(dl.setDrop || 0, sec.sets.length - 1)
      if (drop > 0) sec.sets = sec.sets.slice(0, sec.sets.length - drop)
    })
  }
  return day
}

// day 정의 목록 (칩/요일/카운트용 — 활성 블록 없으면 routine.js 폴백)
export function dayDefs(): WorkoutDay[] {
  const rec = activeRecovery()
  if (rec) return rec.phase.days
  const p = activeProgram()
  return p ? p.days : days.map((d) => ROUTINE[d])
}
export function dayCount(): number {
  return dayDefs().length
}

// ============ 수행 기반 진행 ============
// 증량은 달력이 아니라 기록을 보고 정한다. 빠진 주는 무게가 그대로고, 버거웠던 세션은 증량에 세지 않는다.
// 오늘 기록은 보지 않는다 — 세션 도중에 목표 무게가 바뀌면 안 된다 (백오프 연동만 예외).

const isWorkLabel = (label: string) => !/^W\d/.test(label)

// 메인 섹션 meta에 상한이 없을 때: 실패 직전(RPE 9.5 이상)은 성공으로 치지 않는다.
const DEFAULT_RPE_CAP = 9

/// meta의 'RPE 8', 'RPE 8~9'에서 상한을 읽는다.
function rpeCap(meta: string): number {
  const m = meta.match(/RPE\s*(\d+(?:\.\d+)?)(?:\s*[~–-]\s*(\d+(?:\.\d+)?))?/i)
  return m ? parseFloat(m[2] || m[1]) : DEFAULT_RPE_CAP
}

// 지난 기록은 오늘 세션 중에 바뀌지 않으니 한 번 읽어 둔다. 기록을 저장·삭제하면 비운다.
let pastLogCache: { key: string; logs: SessionLog[] } | null = null

function allPastLogs(): SessionLog[] {
  const today = todayStr()
  const key = today + '|' + (localStorage.getItem(LOG_INDEX_KEY) || '')
  if (pastLogCache && pastLogCache.key === key) return pastLogCache.logs
  const logs = lsGet<string[]>(LOG_INDEX_KEY, [])
    .filter((d) => d < today)
    .map(loadLogByDate)
    .filter((l): l is SessionLog => !!l)
  pastLogCache = { key, logs }
  return logs
}

export function invalidatePastLogs() {
  pastLogCache = null
}

/// 한 세션에서 이 섹션이 목표를 채웠는지. 손대지 않았거나 코치가 조정한 날은 판단하지 않는다(null).
function judgeSection(log: SessionLog, sec: WorkoutSection): 'success' | 'fail' | null {
  if (log.adjusted) return null
  const planned = sec.sets.filter((s) => isWorkLabel(s.label)).length
  const entries = log.sets.filter((en) => en.sec === sec.title && isWorkLabel(en.label))
  if (!planned || !entries.length) return null
  const done = entries.filter((en) => en.done)
  if (done.length < planned) return 'fail'
  const cap = rpeCap(sec.meta)
  for (const en of done) {
    const tw = parseNum(en.targetW)
    const aw = parseNum(en.actualW ?? en.targetW)
    if (tw !== null && aw !== null && aw < tw) return 'fail'
    const tr = parseNum(en.targetR)
    const ar = parseNum(en.actualR ?? en.targetR)
    if (tr !== null && ar !== null && ar < tr) return 'fail'
    if (en.rpe !== null && en.rpe > cap) return 'fail'
  }
  return 'success'
}

/// 진행 규칙이 걸린 섹션마다 쌓인 kg. 성공한 세션마다 perWeek를 더하고,
/// 연속 2번 실패하면 지금 보이는 무게에서 원판 한 단위를 내린다. 디로드 주 기록은 세지 않는다.
export function earnedProgress(p: Program, slot: number): Record<number, number> {
  const out: Record<number, number> = {}
  const rules = (p.progression || []).filter((r) => r.dayIdx === slot - 1)
  if (!rules.length) return out
  const step = plateStep()
  const logs = allPastLogs().filter(
    (l) =>
      l.daySlot === slot &&
      l.programId === (p.id ?? null) &&
      (!p.startDate || l.date >= p.startDate) &&
      !(p.deload && l.week === p.deload.week),
  )
  const sections = p.days[slot - 1].sections
  for (const rule of rules) {
    const sec = sections[rule.sectionIdx]
    if (!sec) continue
    // 백오프는 그날 탑세트가 버거웠으면 (백오프 자체는 채웠어도) 성공으로 치지 않는다.
    const top = /백오프/.test(sec.title) ? pairedTop(sections, rule.sectionIdx) : null
    let gained = 0
    let misses = 0
    for (const log of logs) {
      let r = judgeSection(log, sec)
      if (r === 'success' && top && judgeSection(log, top) === 'fail') r = 'fail'
      if (r === 'success') {
        gained += rule.perWeek || 0
        misses = 0
      } else if (r === 'fail' && ++misses >= 2) {
        gained = (Math.floor(gained / step + 1e-9) - 1) * step
        misses = 0
      }
    }
    out[rule.sectionIdx] = gained
  }
  return out
}

/// 백오프 섹션 앞에 있는 같은 종목 탑세트 섹션
function pairedTop(sections: WorkoutSection[], backIdx: number): WorkoutSection | null {
  const lift = liftKey(sections[backIdx].sets.find((s) => isWorkLabel(s.label))?.name || '')
  for (let i = backIdx - 1; i >= 0; i--) {
    const s = sections[i]
    if (/탑/.test(s.title) && s.sets.some((st) => liftKey(st.name) === lift)) return s
  }
  return null
}

const REP_RANGE = /^(\d+)\s*[–~-]\s*(\d+)$/

/// 보조 종목(무게 비움·HEAVY + 횟수 범위)은 같은 요일 지난 기록의 무게를 이어 주고,
/// 모든 세트가 범위 상단을 채웠으면 무게를 올리라고 안내한다 (더블 프로그레션).
/// 머신·덤벨은 올리는 폭이 제각각이라 무게는 사용자가 정한다.
function carryAccessories(day: WorkoutDay, slot: number, factor: number, skip: (l: SessionLog) => boolean) {
  let logs: SessionLog[] | null = null
  day.sections.forEach((sec) => {
    const work = sec.sets.filter((s) => isWorkLabel(s.label))
    const isAccessory =
      work.length > 0 &&
      work.every((s) => s.unit === 'kg' && REP_RANGE.test(s.reps) && (s.weight === '' || s.weight.toUpperCase() === 'HEAVY'))
    if (!isAccessory) return
    // 회복 중에는 같은 회복 루틴의 기록 어디서든(단계·day 무관, 같은 종목 이름으로) 무게를 이어 받는다.
    // 일반 루틴은 같은 day 기록에서만, 회복 기록은 빼고 이어 받는다.
    const rec = activeRecovery()
    logs =
      logs ||
      allPastLogs().filter((l) =>
        rec ? !!l.programId && l.programId.startsWith(`recovery:${rec.state.planId}:`) : l.daySlot === slot && !isRecoveryLog(l) && !skip(l),
      )
    for (let k = logs.length - 1; k >= 0; k--) {
      const done = logs[k].sets.filter((en) => en.sec === sec.title && en.done && isWorkLabel(en.label))
      const weights = done.map((en) => parseNum(en.actualW)).filter((w): w is number => w !== null && w > 0)
      if (!weights.length) continue
      const last = weights[weights.length - 1]
      work.forEach((s) => (s.weight = fmtNum(factor === 1 ? last : Math.round(last * factor))))
      const top = parseInt(REP_RANGE.exec(work[0].reps)![2], 10)
      const allTop = done.length >= work.length && done.every((en) => (parseNum(en.actualR) ?? 0) >= top)
      if (allTop && factor === 1) sec.meta = '↑ 지난번 상단 달성 · 무게 올리기' + (sec.meta ? ' · ' + sec.meta : '')
      break
    }
  })
}

/// 오늘 탑세트를 계획과 다른 무게로 했거나 RPE 상한을 넘겼으면, 뒤따르는 같은 종목 백오프를
/// 실제 탑세트 기준 비율로 다시 잡는다. 상한을 넘겼으면 원판 한 단위 더 내린다.
function linkBackoffs(day: WorkoutDay, log: SessionLog | null) {
  if (!log) return
  day.sections.forEach((top, ti) => {
    if (!/탑/.test(top.title)) return
    const topSet = top.sets.find((s) => isWorkLabel(s.label))
    const en = topSet && log.sets.find((e) => e.sec === top.title && e.label === topSet.label && e.done)
    if (!topSet || !en) return
    const planned = parseNum(topSet.weight)
    const actual = parseNum(en.actualW ?? en.targetW)
    if (!planned || !actual) return
    const over = en.rpe !== null && en.rpe > rpeCap(top.meta)
    if (actual === planned && !over) return
    const lift = liftKey(topSet.name)
    const back = day.sections
      .slice(ti + 1)
      .find((s) => /백오프/.test(s.title) && s.sets.some((st) => liftKey(st.name) === lift))
    if (!back) return
    back.sets.forEach((st) => {
      const w = parseNum(st.weight)
      if (w === null || !isWorkLabel(st.label)) return
      if (log.sets.some((e) => e.sec === back.title && e.label === st.label && e.done)) return
      st.weight = String(floorPlate(actual * (w / planned)) - (over ? plateStep() : 0))
      st._changed = true
    })
    back.meta = (over ? '탑세트 RPE 초과 → 한 단계 낮춤' : `탑세트 ${fmtNum(actual)}kg 기준`) + (back.meta ? ' · ' + back.meta : '')
  })
}

// 주차 적용된 "계획" day (오버라이드 적용 전)
export function templateDayFor(slot: number): WorkoutDay {
  const rec = activeRecovery()
  const p = rec ? null : activeProgram()
  let day: WorkoutDay
  if (rec) {
    day = JSON.parse(JSON.stringify(rec.phase.days[slot - 1] || rec.phase.days[0]))
    carryAccessories(day, slot, 1, () => false)
  } else if (p) {
    const week = currentWeek(p)
    const dl = p.deload
    day = materializeDay(p, week, slot, earnedProgress(p, slot))
    // 이 블록의 디로드 주 무게는 이어 받지 않는다. 디로드 주에는 이어 받은 무게도 같은 비율로 낮춘다.
    carryAccessories(day, slot, dl && week === dl.week ? dl.weightFactor || 0.85 : 1, (l) => !!dl && l.programId === p.id && l.week === dl.week)
  } else {
    day = JSON.parse(JSON.stringify(ROUTINE[days[slot - 1]]))
    carryAccessories(day, slot, 1, () => false)
  }
  linkBackoffs(day, todayLogFor(slot))
  return day
}

// 오늘의 유효 day = 당일 오버라이드(미철회) || 주차 계획
export function dayFor(slot: number): WorkoutDay {
  const ovr = todayOverrideFor(slot)
  return ovr ? ovr.effectiveDay : templateDayFor(slot)
}

export function validateProgram(p: Program | null | undefined): string | null {
  if (!p || typeof p !== 'object') return '객체가 아님'
  if (!p.name) return 'name 없음'
  if (!Number.isInteger(p.weeks) || p.weeks < 1 || p.weeks > 12) return 'weeks 범위(1~12) 오류'
  if (!Array.isArray(p.days) || !p.days.length || p.days.length > 7) return 'days는 1~7개'
  p.daysPerWeek = p.days.length
  const palette = ['#ff2d2d', '#ff9500', '#00d4ff', '#a855f7', '#00ff88', '#ffdd00', '#ff2d8d']
  for (let di = 0; di < p.days.length; di++) {
    const d = p.days[di]
    if (!d || !d.title) return 'D' + (di + 1) + ' title 없음'
    if (!Array.isArray(d.sections) || !d.sections.length) return 'D' + (di + 1) + ' sections 없음'
    if (!/^#[0-9a-fA-F]{6}$/.test(d.color || '')) d.color = palette[di % palette.length]
    d.day = d.day || d.weekday || null
    d.tag = d.tag || ''
    for (const sec of d.sections) {
      if (!sec || !sec.title || !Array.isArray(sec.sets) || !sec.sets.length) return 'D' + (di + 1) + ' 섹션 형식 오류'
      sec.rest = Number.isInteger(sec.rest) ? Math.min(Math.max(sec.rest, 0), 600) : 90
      sec.meta = sec.meta || ''
      for (const st of sec.sets) {
        if (!st || !st.name || !st.label) return 'D' + (di + 1) + ' 세트 형식 오류 (name/label)'
        st.weight = String(st.weight ?? '')
        st.reps = String(st.reps ?? '')
        st.unit = st.unit || (st.weight && !isNaN(parseFloat(st.weight)) ? 'kg' : '')
        if (st.weight && isNaN(parseFloat(st.weight)) && !['BAR', 'BW', 'HEAVY'].includes(st.weight.toUpperCase())) {
          return 'D' + (di + 1) + ' weight 형식 오류: ' + st.weight
        }
      }
    }
  }
  for (const r of p.progression || []) {
    if (!r || r.rule !== 'linear_kg') return '지원하지 않는 진행 규칙'
    const d = p.days[r.dayIdx]
    if (!d || !d.sections[r.sectionIdx]) return 'progression 참조 오류'
    if (!d.sections[r.sectionIdx].sets.some((s) => !isNaN(parseFloat(s.weight)))) return 'progression 대상에 숫자 무게 없음'
    if (typeof r.perWeek !== 'number' || Math.abs(r.perWeek) > 10) return 'perWeek 범위 오류'
  }
  if (p.deload && (!Number.isInteger(p.deload.week) || p.deload.week < 1 || p.deload.week > p.weeks)) return 'deload.week 범위 오류'
  try {
    const probe = Object.assign({}, p, { startDate: todayStr() })
    for (let w = 1; w <= p.weeks; w++) for (let s = 1; s <= p.days.length; s++) materializeDay(probe, w, s)
  } catch (e) {
    return '주차 전개 실패: ' + (e as Error).message
  }
  return null
}

// 적용: 기존 블록은 아카이브로, 새 블록 활성화. 시작일은 사용자가 카드에서 고른다.
/// 진행 중인 블록을 보관함으로 옮기고 내린다. 블록이 없으면 routine.json(기본 루틴)이 쓰인다. 기록은 건드리지 않는다.
export function clearProgram() {
  const old = activeProgram()
  if (!old) return
  const arch = lsGet<Program[]>(PROGRAM_ARCHIVE_KEY, [])
  arch.push(Object.assign({}, old, { status: 'archived', archivedAt: new Date().toISOString() }))
  lsSet(PROGRAM_ARCHIVE_KEY, arch)
  localStorage.removeItem(PROGRAM_KEY)
}

export function applyProgram(program: Program, start: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start.trim())) return false
  clearProgram()
  lsSet(
    PROGRAM_KEY,
    Object.assign({}, program, {
      schemaVersion: 1,
      id: 'prog_' + Math.random().toString(36).slice(2, 10),
      status: 'active',
      startDate: start.trim(),
      createdAt: new Date().toISOString(),
    }),
  )
  return true
}

// ============ DAY OVERRIDE (당일 조정 — 날짜 키, 자연 만료) ============
export function overrideKey(date: string) {
  return V4 + 'override-' + date
}
export function loadOverride(date: string): Override | null {
  return lsGet<Override | null>(overrideKey(date), null)
}

export function todayOverrideFor(slot: number): Override | null {
  if (!activeRecovery() && !activeProgram() && !todayLogFor(slot)) return null
  const o = loadOverride(todayStr())
  return o && !o.revoked && o.daySlot === slot ? o : null
}

// 진행 중 세션 로그의 s/i를 새 유효 day에 리매핑 (섹션제목+이름+라벨 매칭)
export function remapLogToDay(log: SessionLog, day: WorkoutDay) {
  const map: Record<string, { s: number; i: number }> = {}
  day.sections.forEach((sec, s) =>
    sec.sets.forEach((set, i) => {
      map[sec.title + '|' + set.name + '|' + set.label] = { s, i }
    }),
  )
  log.sets.forEach((en) => {
    const pos = map[en.sec + '|' + en.name + '|' + en.label]
    if (pos) {
      en.s = pos.s
      en.i = pos.i
    } else {
      en.s = -1
      en.i = -1 // 계획에서 빠진 세트 — 기록은 보존, 화면 매칭만 해제
    }
  })
  log.totalSets = countTotalSets(day)
}

export function revertOverride(slot: number) {
  const o = loadOverride(todayStr())
  if (!o || o.daySlot !== slot) return
  o.revoked = true
  lsSet(overrideKey(o.date), o)
  const log = todayLogFor(slot)
  if (log) {
    remapLogToDay(log, templateDayFor(slot))
    log.adjusted = null
    saveLog(log, false)
  }
}

// ============ LIFT KEY ============
const LIFT_MAP = [
  { key: 'SQ', re: /스쿼트|squat/i },
  { key: 'BP', re: /벤치|bench/i },
  { key: 'DL', re: /데드|deadlift/i },
  { key: 'OHP', re: /OHP|오버헤드|밀리터리/i },
]

function liftKey(name: string): string | null {
  return LIFT_MAP.find((m) => m.re.test(name))?.key ?? null
}

// ============ ROUTER ============
export type Route =
  | { redirect: string }
  | { view: 'today'; slot: number }
  | { view: 'log' }
  | { view: 'logDetail'; date: string }
  | { view: 'settings' }

export function parseRoute(): Route {
  const h = location.hash.replace(/^#\/?/, '')
  const parts = h.split('/').filter(Boolean)

  const legacy = parts[0] && parts[0].match(/^day(\d+)$/)
  if (legacy) return { redirect: '#/today/' + legacy[1] }

  if (parts[0] === 'log') {
    if (parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[1])) return { view: 'logDetail', date: parts[1] }
    return { view: 'log' }
  }
  if (parts[0] === 'settings') return { view: 'settings' }

  let slot = parts[0] === 'today' ? parseInt(parts[1], 10) : NaN
  if (!slot || slot < 1 || slot > dayCount()) slot = defaultSlot()
  return { view: 'today', slot }
}

// 기본 day: ⓪오늘 진행 중 세션 → ①오늘 요일에 스케줄된 day → ②이번 주 첫 미수행 → ③slot 1
export function defaultSlot(): number {
  const log = loadLogByDate(todayStr())
  if (log && log.daySlot >= 1 && log.daySlot <= dayCount() && sharesRoutineWithToday(log)) return log.daySlot
  if (activeRecovery()) return recoveryDefaultSlot()
  const wd = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date().getDay()]
  const idx = dayDefs().findIndex((d) => (d.day || '').toUpperCase() === wd)
  if (idx >= 0) return idx + 1
  const done = weekDoneSlots()
  const defs = dayDefs()
  // 이름표가 있는 대체 루틴은 직접 선택할 때만 사용한다.
  for (let s = 1; s <= defs.length; s++) if (!done.has(s) && !defs[s - 1].chip) return s
  return 1
}

export function navigate(hash: string) {
  location.hash = hash
}

// ============ EXPORT DATA ============
/// 브라우저 다운로드로 기록 파일을 저장한다.
export async function exportData(): Promise<'saved'> {
  const data: Record<string, unknown> = {}
  for (let k = 0; k < localStorage.length; k++) {
    const key = localStorage.key(k)
    if (key && key.startsWith(V4) && !DEVICE_ONLY_KEYS.has(key)) {
      try {
        data[key] = JSON.parse(localStorage.getItem(key) as string)
      } catch {
        data[key] = localStorage.getItem(key)
      }
    }
  }
  const content = JSON.stringify(data, null, 2)
  const filename = 'gym-export-' + todayStr() + '.json'
  const mimeType = 'application/json'

  const blob = new Blob([content], { type: mimeType })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  // 클릭 직후 바로 해제하면 브라우저가 다운로드를 시작하기 전에 URL 이 사라질 수 있다.
  const href = a.href
  setTimeout(() => URL.revokeObjectURL(href), 10_000)
  return 'saved'
}
