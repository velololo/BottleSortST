import { createGameView } from '../src/ui/game-view.js';
const launcher = document.getElementById('bsort-dev-launch');
const view = createGameView();
launcher.addEventListener('click', () => view.open(launcher));
launcher.click();
