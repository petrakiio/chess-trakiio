import { CSSProperties, DragEvent as ReactDragEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';

const glyphs: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};

interface ChessBoardProps {
  fen: string;
  moves?: Array<{ ply: number; san: string; fenBefore: string; fenAfter: string }>;
  lastMove?: { san: string; fenBefore: string; fenAfter: string } | null;
  orientation?: 'white' | 'black';
  disabled?: boolean;
  animationDurationMs?: number;
  theme?: 'classic' | 'wood' | 'blue';
  pieceSet?: 'unicode' | 'letters';
  showCoordinates?: boolean;
  showMoveEffects?: boolean;
  onMove: (from: string, to: string, promotion?: string) => void;
}

interface PieceAnimation {
  dx: number;
  dy: number;
}

function getConfirmedMoves(
  fromFen: string,
  toFen: string,
  moves: Array<{ san: string; fenBefore: string; fenAfter: string }>,
) {
  const firstMoveIndex = moves.findIndex((move) => move.fenBefore === fromFen);
  if (firstMoveIndex < 0) return [];

  const confirmed: typeof moves = [];
  let position = fromFen;
  for (const move of moves.slice(firstMoveIndex)) {
    if (move.fenBefore !== position) break;
    confirmed.push(move);
    position = move.fenAfter;
    if (position === toFen) return confirmed;
  }
  return [];
}

function getPieceAnimations(
  fromFen: string,
  toFen: string,
  moves: Array<{ san: string; fenBefore: string; fenAfter: string }>,
  files: string[],
  ranks: string[],
): Record<string, PieceAnimation> {
  const confirmedMoves = getConfirmedMoves(fromFen, toFen, moves);
  if (!confirmedMoves.length) return {};

  const board = new Chess(fromFen);
  const origins = new Map<Square, Square>();
  for (const rank of ranks) {
    for (const file of files) {
      const square = `${file}${rank}` as Square;
      if (board.get(square)) origins.set(square, square);
    }
  }

  for (const record of confirmedMoves) {
    const move = board.move(record.san);
    if (!move || board.fen() !== record.fenAfter) return {};
    const origin = origins.get(move.from) ?? move.from;
    origins.delete(move.from);
    if (move.captured) {
      const capturedSquare = move.isEnPassant()
        ? `${move.to[0]}${move.from[1]}` as Square
        : move.to;
      origins.delete(capturedSquare);
    }
    origins.set(move.to, origin);

    if (move.isKingsideCastle() || move.isQueensideCastle()) {
      const rank = move.color === 'w' ? '1' : '8';
      const rookFrom = `${move.isKingsideCastle() ? 'h' : 'a'}${rank}` as Square;
      const rookTo = `${move.isKingsideCastle() ? 'f' : 'd'}${rank}` as Square;
      const rookOrigin = origins.get(rookFrom) ?? rookFrom;
      origins.delete(rookFrom);
      origins.set(rookTo, rookOrigin);
    }
  }
  if (board.fen() !== toFen) return {};

  const animations: Record<string, PieceAnimation> = {};
  for (const [destination, origin] of origins) {
    if (destination === origin) continue;
    animations[destination] = {
      dx: files.indexOf(origin[0]) - files.indexOf(destination[0]),
      dy: ranks.indexOf(origin[1]) - ranks.indexOf(destination[1]),
    };
  }
  return animations;
}

export default function ChessBoard({
  fen,
  moves = [],
  lastMove = null,
  orientation = 'white',
  disabled = false,
  animationDurationMs = 180,
  theme = 'classic',
  pieceSet = 'unicode',
  showCoordinates = true,
  showMoveEffects = true,
  onMove,
}: ChessBoardProps) {
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; color: 'w' | 'b' } | null>(null);
  const [pieceAnimations, setPieceAnimations] = useState<Record<string, PieceAnimation>>({});
  const previousFen = useRef(fen);
  const animationTimer = useRef<number | null>(null);
  const chess = useMemo(() => new Chess(fen), [fen]);
  const moveHistoryKey = moves.map((move) => `${move.ply}:${move.san}:${move.fenBefore}:${move.fenAfter}`).join('|');
  const files = useMemo(
    () => orientation === 'white' ? 'abcdefgh'.split('') : 'hgfedcba'.split(''),
    [orientation],
  );
  const ranks = useMemo(
    () => orientation === 'white' ? '87654321'.split('') : '12345678'.split(''),
    [orientation],
  );
  const visualLastMove = useMemo(() => {
    if (!showMoveEffects || !lastMove || lastMove.fenAfter !== fen) {
      return { squares: [] as Square[], captured: null as Square | null };
    }
    try {
      const before = new Chess(lastMove.fenBefore);
      const move = before.move(lastMove.san);
      if (!move) return { squares: [] as Square[], captured: null as Square | null };
      const squares = [move.from, move.to] as Square[];
      if (move.isKingsideCastle()) {
        const rank = move.color === 'w' ? '1' : '8';
        squares.push(`h${rank}` as Square, `f${rank}` as Square);
      } else if (move.isQueensideCastle()) {
        const rank = move.color === 'w' ? '1' : '8';
        squares.push(`a${rank}` as Square, `d${rank}` as Square);
      }
      const captured = !move.captured ? null
        : move.isEnPassant() ? `${move.to[0]}${move.from[1]}` as Square
          : move.to;
      return { squares, captured };
    } catch {
      return { squares: [] as Square[], captured: null as Square | null };
    }
  }, [lastMove, fen, showMoveEffects]);

  useLayoutEffect(() => {
    const previous = previousFen.current;
    previousFen.current = fen;
    if (previous === fen) return;
    if (animationTimer.current !== null) window.clearTimeout(animationTimer.current);
    animationTimer.current = null;
    if (!showMoveEffects) {
      setPieceAnimations({});
      return;
    }
    const history = moves.length ? moves : lastMove ? [{ san: lastMove.san, fenBefore: lastMove.fenBefore, fenAfter: lastMove.fenAfter }] : [];
    const next = getPieceAnimations(previous, fen, history, files, ranks);
    setPieceAnimations(next);
    if (Object.keys(next).length) {
      animationTimer.current = window.setTimeout(() => {
        setPieceAnimations({});
        animationTimer.current = null;
      }, Math.max(100, animationDurationMs + 30));
    }
  }, [fen, moveHistoryKey, lastMove?.san, lastMove?.fenBefore, lastMove?.fenAfter, files, ranks, animationDurationMs, showMoveEffects]);

  useLayoutEffect(() => {
    return () => {
      if (animationTimer.current !== null) window.clearTimeout(animationTimer.current);
    };
  }, []);

  const targets = selected
    ? new Set(chess.moves({ square: selected, verbose: true }).map((move) => move.to))
    : new Set<string>();

  const checkedKing = showMoveEffects && chess.isCheck()
    ? ranks.flatMap((rank) => files.map((file) => `${file}${rank}` as Square))
      .find((square) => chess.get(square)?.type === 'k' && chess.get(square)?.color === chess.turn()) ?? null
    : null;

  function submitMove(from: Square, to: Square) {
    const piece = chess.get(from);
    if (piece?.type === 'p' && (to.endsWith('8') || to.endsWith('1'))) {
      setPromotion({ from, to, color: piece.color });
    } else {
      onMove(from, to);
      setSelected(null);
    }
  }

  function clickSquare(square: Square) {
    if (disabled) return;
    const piece = chess.get(square);
    if (selected && targets.has(square)) {
      submitMove(selected, square);
      return;
    }
    if (piece && piece.color === chess.turn()) setSelected(square);
    else setSelected(null);
  }

  function startDrag(square: Square, event: ReactDragEvent<HTMLButtonElement>) {
    if (disabled || chess.get(square)?.color !== chess.turn()) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData('text/plain', square);
    event.dataTransfer.effectAllowed = 'move';
    setSelected(square);
  }

  function dropOnSquare(square: Square, event: ReactDragEvent<HTMLButtonElement>) {
    event.preventDefault();
    const from = event.dataTransfer.getData('text/plain') as Square;
    const isLegalTarget = chess.moves({ square: from, verbose: true }).some((move) => move.to === square);
    if (!disabled && from !== square && isLegalTarget) submitMove(from, square);
    setSelected(null);
  }

  function choosePromotion(piece: 'q' | 'r' | 'b' | 'n') {
    if (!promotion) return;
    onMove(promotion.from, promotion.to, piece);
    setPromotion(null);
    setSelected(null);
  }

  return (
    <div className="board-wrapper">
    <div className="chessboard" data-theme={theme} role="grid" aria-label="Tabuleiro de xadrez">
      {ranks.flatMap((rank, row) => files.map((file, column) => {
        const square = `${file}${rank}` as Square;
        const piece = chess.get(square);
        const isSelected = selected === square;
        const isTarget = targets.has(square);
        return (
          <button
            type="button"
            role="gridcell"
            key={square}
            className={`board-square ${(row + column) % 2 ? 'dark' : 'light'}${isSelected ? ' selected' : ''}${isTarget ? ' target' : ''}${visualLastMove.squares.includes(square) ? ' last-move' : ''}${visualLastMove.captured === square ? ' captured-square' : ''}${square === checkedKing ? ' in-check' : ''}`}
            onClick={() => clickSquare(square)}
            draggable={!disabled && piece?.color === chess.turn()}
            onDragStart={(event) => startDrag(square, event)}
            onDragOver={(event) => {
              if (!disabled && targets.has(square)) event.preventDefault();
            }}
            onDrop={(event) => dropOnSquare(square, event)}
            aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'branca' : 'preta'} ${piece.type}` : ''}`}
          >
            {showCoordinates && column === 0 && <span className="board-coordinate rank-coordinate" aria-hidden="true">{rank}</span>}
            {showCoordinates && row === 7 && <span className="board-coordinate file-coordinate" aria-hidden="true">{file}</span>}
            {piece && <span
              className={`${piece.color === 'w' ? 'piece white-piece' : 'piece black-piece'}${pieceSet === 'letters' ? ' letters-piece' : ''}${pieceAnimations[square] ? ' piece-animated' : ''}`}
              style={pieceAnimations[square] ? {
                '--move-x': `${pieceAnimations[square].dx * 100}%`,
                '--move-y': `${pieceAnimations[square].dy * 100}%`,
                '--piece-animation-duration': `${animationDurationMs}ms`,
              } as CSSProperties : undefined}
            >{pieceSet === 'unicode' ? glyphs[`${piece.color}${piece.type}`] : piece.type.toUpperCase()}</span>}
          </button>
        );
      }))}
    </div>
    {promotion && <div className="promotion-picker" role="group" aria-label="Escolha a peça para promoção">
      {(['q', 'r', 'b', 'n'] as const).map((piece) => <button type="button" key={piece} onClick={() => choosePromotion(piece)} aria-label={`Promover para ${piece}`}>
        {glyphs[`${promotion.color}${piece}`]}
      </button>)}
      <button type="button" className="cancel-promotion" onClick={() => setPromotion(null)}>Cancelar</button>
    </div>}
    </div>
  );
}
