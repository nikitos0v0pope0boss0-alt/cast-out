import { useState } from 'react';
import {
  AGE_RANGE, BODY_TYPES, BUILDS, FACES, HAIRSTYLES, HAIR_COLORS, HEIGHT_RANGE, SKIN_COLORS, WEIGHT_RANGE, type Character,
} from '../../../shared/domain.ts';
import { CharacterView } from '../three/CharacterView.tsx';
import type { Worn } from '../three/character.ts';
import { Chips } from './ui.tsx';

type Step = 'base' | 'body' | 'look';
const STEPS: [Step, string][] = [['base', 'Профиль'], ['body', 'Фигура'], ['look', 'Внешность']];

export function CharacterEditor({ initial, nickname, worn = {}, submitLabel, busy, onSubmit }: {
  initial: Character; nickname: string; worn?: Worn; submitLabel: string; busy: boolean;
  onSubmit: (character: Character, nickname: string) => void;
}) {
  const [c, setC] = useState(initial);
  const [nick, setNick] = useState(nickname);
  const [step, setStep] = useState<Step>('base');
  const set = <K extends keyof Character>(k: K, v: Character[K]) => setC((x) => ({ ...x, [k]: v }));
  const nickOk = /^[A-Za-zА-Яа-яЁё0-9_.]{3,18}$/.test(nick.trim());
  const nameOk = c.name.trim().length >= 2;
  const index = STEPS.findIndex((s) => s[0] === step);
  const last = index === STEPS.length - 1;

  const range = (label: string, key: 'age' | 'height' | 'weight', r: readonly [number, number], unit: string) => (
    <label className="field"><span>{label}<b>{c[key]} {unit}</b></span>
      <input type="range" min={r[0]} max={r[1]} value={c[key]} onChange={(e) => set(key, Number(e.target.value))} /></label>
  );
  const pills = (label: string, options: readonly string[], value: number, pick: (i: number) => void) => (
    <div className="field"><span>{label}</span><div className="pills">{options.map((o, i) => <button type="button" key={o} className={i === value ? 'chip active' : 'chip'} onClick={() => pick(i)}>{o}</button>)}</div></div>
  );
  const swatches = <T extends string>(label: string, options: readonly T[], value: T, pick: (v: T) => void) => (
    <div className="field"><span>{label}</span><div className="swatches">{options.map((o) => <button type="button" key={o} aria-label={`${label} ${o}`} className={o === value ? 'swatch active' : 'swatch'} style={{ background: o }} onClick={() => pick(o)} />)}</div></div>
  );

  return (
    <div className="editor">
      <div className="editor-preview"><CharacterView character={c} worn={worn} focus={step === 'look' ? 'head' : 'body'} /></div>
      <div className="editor-panel">
        <Chips value={step} options={STEPS} onChange={setStep} />
        <div className="editor-fields">
          {step === 'base' && <>
            <label className="field"><span>Имя персонажа</span><input name="name" value={c.name} maxLength={24} placeholder="Например, Алекс" onChange={(e) => set('name', e.target.value)} /></label>
            <label className="field"><span>Никнейм</span><input name="nickname" value={nick} maxLength={18} placeholder="3–18 символов" autoCapitalize="off" onChange={(e) => setNick(e.target.value)} />
              {nick !== '' && !nickOk && <small>Буквы, цифры, «_» и «.», от 3 символов</small>}</label>
            {range('Возраст', 'age', AGE_RANGE, 'лет')}
          </>}
          {step === 'body' && <>
            <div className="field"><span>Тип фигуры</span><Chips value={c.bodyType} options={Object.entries(BODY_TYPES) as [Character['bodyType'], string][]} onChange={(v) => set('bodyType', v)} /></div>
            <div className="field"><span>Телосложение</span><Chips value={c.build} options={Object.entries(BUILDS) as [Character['build'], string][]} onChange={(v) => set('build', v)} /></div>
            {range('Рост', 'height', HEIGHT_RANGE, 'см')}
            {range('Вес', 'weight', WEIGHT_RANGE, 'кг')}
          </>}
          {step === 'look' && <>
            {pills('Лицо', FACES, c.face, (i) => set('face', i))}
            {pills('Причёска', HAIRSTYLES, c.hair, (i) => set('hair', i))}
            {swatches('Цвет волос', HAIR_COLORS, c.hairColor as (typeof HAIR_COLORS)[number], (v) => set('hairColor', v))}
            {swatches('Цвет кожи', SKIN_COLORS, c.skin as (typeof SKIN_COLORS)[number], (v) => set('skin', v))}
          </>}
        </div>
        <button type="button" className="btn primary wide" disabled={busy || (last && (!nickOk || !nameOk)) || (step === 'base' && (!nickOk || !nameOk))}
          onClick={() => (last ? onSubmit(c, nick.trim()) : setStep(STEPS[index + 1]![0]))}>{last ? submitLabel : 'Дальше'}</button>
        {!last && initial.name !== '' && <button type="button" className="btn wide" disabled={busy || !nickOk || !nameOk} onClick={() => onSubmit(c, nick.trim())}>{submitLabel}</button>}
      </div>
    </div>
  );
}
