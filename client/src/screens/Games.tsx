import { Cases } from './Cases.tsx';
import { Upgrader } from './Upgrader.tsx';
import { Icon } from '../components/ui.tsx';
import { useStore } from '../store.tsx';

/** Вкладка «Игры»: список игр. Кейсы и апгрейдер открываются внутри неё. */
export function Games() {
  const { gameView, setGameView } = useStore();
  if (gameView === 'cases') return <><button type="button" className="back" onClick={() => setGameView('menu')}>← Игры</button><Cases /></>;
  if (gameView === 'upgrader') return <><button type="button" className="back" onClick={() => setGameView('menu')}>← Игры</button><Upgrader /></>;
  return (
    <div className="page">
      <h1>Игры</h1>
      <p className="lead">Открывай кейсы и улучшай вещи. Результат всегда определяет сервер.</p>
      <div className="ios-list">
        <button type="button" className="ios-row" data-game="cases" onClick={() => setGameView('cases')}>
          <span className="ios-ico"><Icon name="cases" size={20} /></span>
          <span className="ios-text"><b>Кейсы</b><small>Шансы видны до открытия</small></span>
          <span className="ios-chev">›</span>
        </button>
        <button type="button" className="ios-row" data-game="upgrader" onClick={() => setGameView('upgrader')}>
          <span className="ios-ico"><Icon name="upgrader" size={20} /></span>
          <span className="ios-text"><b>Апгрейдер</b><small>Рискни вещью ради более ценной</small></span>
          <span className="ios-chev">›</span>
        </button>
      </div>
    </div>
  );
}
