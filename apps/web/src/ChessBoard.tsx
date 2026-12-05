import { CSSProperties, DragEvent as ReactDragEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';

const glyphs: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};

interface ChessBoardProps {
  fen: string;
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

export default function ChessBoard({
  fen,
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
      return { squares, captured: move.captured ? move.to : null };
    } catch {
      return { squares: [] as Square[], captured: null as Square | null };
    }
  }, [lastMove, fen, showMoveEffects]);

  useLayoutEffect(() => {
    const previous = previousFen.current;
    previousFen.current = fen;
    if (animationTimer.current !== null) {
      window.clearTimeout(animationTimer.current);
      animationTimer.current = null;
    }
    if (!showMoveEffects) {
      setPieceAnimations({});
      return;
    }
    if (previous === fen) return;
    setPieceAnimations({});
    if (!lastMove || lastMove.fenBefore !== previous || lastMove.fenAfter !== fen) return;
    try {
      const before = new Chess(lastMove.fenBefore);
      const move = before.move(lastMove.san);
      if (!move) return;
      const trajectories: Array<{ from: Square; to: Square }> = [{ from: move.from, to: move.to }];
      if (move.isKingsideCastle()) {
        const rank = move.color === 'w' ? '1' : '8';
        trajectories.push({ from: `h${rank}` as Square, to: `f${rank}` as Square });
      } else if (move.isQueensideCastle()) {
        const rank = move.color === 'w' ? '1' : '8';
        trajectories.push({ from: `a${rank}` as Square, to: `d${rank}` as Square });
      }
      const next: Record<string, PieceAnimation> = {};
      for (const trajectory of trajectories) {
        next[trajectory.to] = {
          dx: files.indexOf(trajectory.from[0]) - files.indexOf(trajectory.to[0]),
          dy: ranks.indexOf(trajectory.from[1]) - ranks.indexOf(trajectory.to[1]),
        };
      }
      setPieceAnimations(next);
      animationTimer.current = window.setTimeout(() => {
        setPieceAnimations({});
        animationTimer.current = null;
      }, Math.max(100, animationDurationMs + 30));
    } catch {
      setPieceAnimations({});
    }
    return () => {
      if (animationTimer.current !== null) window.clearTimeout(animationTimer.current);
    };
  }, [fen, lastMove, files, ranks, animationDurationMs, showMoveEffects]);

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
    if (!disabled && from !== square && targets.has(square)) submitMove(from, square);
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
                animationDuration: `${animationDurationMs}ms`,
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
