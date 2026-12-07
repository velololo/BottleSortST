import { clone, pour, validBoard, integer, same, won, validLegacyParams } from './game.js';

export function start({ initial, params, seed, generatorVersion }) {
    return { initial, params, seed, generatorVersion, board: clone(initial), history: [] };
}

export function commit(game, from, to) {
    const move = pour(game.board, from, to, game.params.layers);
    if (!move) return null;
    game.board = move.board;
    game.history.push([from, to, move.count]);
    return move;
}

export function undo(game) {
    const last = game.history.pop();
    if (!last) return false;
    const [from, to, count] = last;
    const board = game.board.slice();
    board[from] = board[from].concat(board[to].slice(-count));
    board[to] = board[to].slice(0, -count);
    game.board = board;
    return true;
}

export function restart(game) {
    game.board = clone(game.initial);
    game.history = [];
}

export function validGame(game) {
    if (!game || !validBoard(game.initial, game.params, true) || won(game.initial, game.params.layers) ||
        !integer(game.seed, 0, 0xffffffff) || !integer(game.generatorVersion, 1, 2) ||
        (game.generatorVersion === 1 && !validLegacyParams(game.params)) ||
        !Array.isArray(game.history) || !validBoard(game.board, game.params)) return false;
    let board = game.initial;
    for (const record of game.history) {
        if (!Array.isArray(record) || record.length !== 3) return false;
        const [from, to, count] = record;
        const move = pour(board, from, to, game.params.layers);
        if (!move || move.count !== count) return false;
        board = move.board;
    }
    return same(board, game.board);
}
