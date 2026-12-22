import { Cases } from './Cases.tsx';
import { Upgrader } from './Upgrader.tsx';
import { Pvp } from './Pvp.tsx';
import { Rate } from './Rate.tsx';
import { Icon } from '../components/ui.tsx';
import { useStore, type GameView } from '../store.tsx';

const GAMES: { view: Exclude<GameView, 'menu'>; icon: string; title: string; hint: string }[] = [
  { view: 'upgrader', icon: 'upgrader', title: 'Апгрейдер', hint: 'Рискни вещью ради более ценной' },
  { view: 'dice', icon: 'cases', title: 'Кости', hint: 'Два игрока, у кого больше — забирает обе вещи' },
  { view: 'cases', icon: 'cases', title: 'Кейсы', hint: 'Шансы видны до открытия' },
  { view: 'rate', icon: 'collection', title: 'Оценки', hint: 'Оцени чужой образ' },
  { view: 'tapper', icon: 'cases', title: 'Таппер', hint: 'Накликай число ближе к скрытому' },
];

/** Вкладка «Игры»: список игр, каждая открывается внутри вкладки. */
export function Games() {
  const { gameView, setGameView } = useStore();
  if (gameView === 'menu') {
    return (
      <div className="page">
        <h1>Игры</h1>
        <div className="ios-list">
          {GAMES.map((g) => (
            <button type="button" key={g.view} className="ios-row" data-game={g.view} onClick={() => setGameView(g.view)}>
              <span className="ios-ico"><Icon name={g.icon} size={20} /></span>
              <span className="ios-text"><b>{g.title}</b><small>{g.hint}</small></span>
              <span className="ios-chev">›</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  const back = <button type="button" className="back" onClick={() => setGameView('menu')}>← Игры</button>;
  const body = gameView === 'cases' ? <Cases />
    : gameView === 'upgrader' ? <Upgrader />
    : gameView === 'dice' ? <Pvp initialMode="dice" />
    : gameView === 'tapper' ? <Pvp initialMode="clicker" />
    : <Rate />;
  return <>{back}{body}</>;
}
