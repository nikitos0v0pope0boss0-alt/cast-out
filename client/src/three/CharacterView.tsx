import type { Character } from '../../../shared/domain.ts';
import { HumanView } from './HumanView.tsx';
import type { Worn } from './character.ts';

/** Персонаж на риге: одежда строится по телу и привязана к скелету. */
export function CharacterView({ character, worn, focus = 'body' }: { character: Character; worn: Worn; focus?: 'body' | 'head' }) {
  return <HumanView gender={character.bodyType === 'feminine' ? 'female' : 'male'} focus={focus} worn={worn} />;
}
