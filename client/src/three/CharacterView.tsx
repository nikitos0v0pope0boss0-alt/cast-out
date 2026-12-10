import type { Character } from '../../../shared/domain.ts';
import { HumanView } from './HumanView.tsx';
import type { Worn } from './character.ts';

/** Персонаж на риге. Одежда пока не отображается: процедурные вещи переделываются под скелет. */
export function CharacterView({ character, focus = 'body' }: { character: Character; worn: Worn; focus?: 'body' | 'head' }) {
  return <HumanView gender={character.bodyType === 'feminine' ? 'female' : 'male'} focus={focus} />;
}
