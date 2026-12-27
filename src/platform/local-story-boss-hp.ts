import { readStoryBossHpOverrides, STORY_BOSS_HP, STORY_BOSS_HP_LIMIT } from '../story/boss-health.ts';
import type { StoryBossHpKey, StoryBossHpOverrides } from '../story/boss-health.ts';

const SAVE_KEY = 'xiaobing.story.boss-hp.local.v1';
const FIELDS = [
  ['scientistFirst', '第一关 · 科学怪人（第一形态）'],
  ['scientistSecond', '第一关 · 科学怪人（第二形态）'],
  ['brawler', '第二关 · 狂拳怪人'],
  ['demonLubu', '第三关 · 魔化吕布'],
] as const satisfies readonly (readonly [StoryBossHpKey, string])[];

/** Deliberately unavailable in hosted builds and the WeChat runtime. */
export function localBossHpTuningEnabled(location: Pick<Location, 'hostname' | 'port' | 'protocol'>) {
  return location.protocol === 'http:' && location.port === '5195' &&
    (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
}

export function setupLocalStoryBossHp(root: HTMLElement) {
  if (!localBossHpTuningEnabled(window.location)) return undefined;
  let overrides: StoryBossHpOverrides = {};
  try { overrides = readStoryBossHpOverrides(JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? 'null')); }
  catch { /* A restricted browser or invalid settings must not block game startup. */ }
  const doc = root.ownerDocument;
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = '剧情 Boss 血量';
  button.hidden = true;
  button.style.cssText = 'position:absolute;z-index:1;top:12px;right:12px;min-height:36px;padding:4px 12px;border:1px solid #f2c98a;border-radius:8px;background:#34221b;color:#ffe6bd;font:inherit;cursor:pointer';
  root.append(button);

  const dialog = doc.createElement('dialog');
  dialog.setAttribute('aria-label', '调整剧情 Boss 血量');
  dialog.style.cssText = 'width:min(calc(100% - 24px),420px);max-height:calc(100% - 24px);padding:20px;border:1px solid #d3a573;border-radius:12px;background:#30211b;color:#ffefd9';
  const form = doc.createElement('form');
  form.style.cssText = 'display:grid;gap:12px';
  const title = doc.createElement('h2');
  title.textContent = '调整剧情 Boss 血量';
  title.style.margin = '0';
  const hint = doc.createElement('p');
  hint.textContent = '输入实际 HP 整数，不是百分比。仅影响本机下一场剧情，不影响对战、闯关和收服后的武将。';
  hint.style.margin = '0';
  form.append(title, hint);

  const inputs = new Map<StoryBossHpKey, HTMLInputElement>();
  for (const [key, name] of FIELDS) {
    const label = doc.createElement('label');
    const input = doc.createElement('input');
    label.textContent = `${name}（默认 ${STORY_BOSS_HP[key]} HP）`;
    label.style.cssText = 'display:grid;gap:4px';
    input.name = key;
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = '1';
    input.max = String(STORY_BOSS_HP_LIMIT);
    input.step = '1';
    input.required = true;
    input.style.cssText = 'width:100%;min-height:36px;padding:4px 8px;font:inherit';
    label.append(input);
    form.append(label);
    inputs.set(key, input);
  }

  const controls = doc.createElement('div');
  controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
  const action = (label: string, type: 'button' | 'submit' = 'button') => {
    const element = doc.createElement('button');
    element.type = type;
    element.textContent = label;
    element.style.cssText = 'min-height:36px;padding:4px 10px;font:inherit;cursor:pointer';
    controls.append(element);
    return element;
  };
  action('恢复默认').addEventListener('click', () => refill({}));
  action('取消').addEventListener('click', () => dialog.close());
  action('保存血量', 'submit');
  const status = doc.createElement('div');
  status.setAttribute('role', 'status');
  form.append(controls, status);
  dialog.append(form);
  doc.body.append(dialog);

  function refill(values: StoryBossHpOverrides) {
    for (const [key, input] of inputs) input.value = String(values[key] ?? STORY_BOSS_HP[key]);
    status.textContent = '';
  }
  button.addEventListener('click', () => {
    refill(overrides);
    dialog.showModal();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    overrides = readStoryBossHpOverrides(Object.fromEntries([...inputs].flatMap(([key, input]) =>
      input.valueAsNumber === STORY_BOSS_HP[key] ? [] : [[key, input.valueAsNumber]])));
    try {
      if (Object.keys(overrides).length) window.localStorage.setItem(SAVE_KEY, JSON.stringify(overrides));
      else window.localStorage.removeItem(SAVE_KEY);
      dialog.close();
    } catch {
      status.textContent = '已应用到本次游戏，但浏览器未允许保存。';
    }
  });
  return { current: () => overrides, showInMenu: (visible: boolean) => { button.hidden = !visible; } };
}
