import { useMemo, useState } from 'react';
import { Chess, Square } from 'chess.js';

const glyphs: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};

interface ChessBoardProps {
  fen: string;
  orientation?: 'white' | 'black';
  disabled?: boolean;
  onMove: (from: string, to: string, promotion?: string) => void;
}

export default function ChessBoard({ fen, orientation = 'white', disabled = false, onMove }: ChessBoardProps) {
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; color: 'w' | 'b' } | null>(null);
  const chess = useMemo(() => new Chess(fen), [fen]);
  const files = orientation === 'white' ? 'abcdefgh'.split('') : 'hgfedcba'.split('');
  const ranks = orientation === 'white' ? '87654321'.split('') : '12345678'.split('');
  const targets = selected
    ? new Set(chess.moves({ square: selected, verbose: true }).map((move) => move.to))
    : new Set<string>();

  function clickSquare(square: Square) {
    if (disabled) return;
    const piece = chess.get(square);
    if (selected && targets.has(square)) {
      const selectedPiece = chess.get(selected);
      if (selectedPiece?.type === 'p' && (square.endsWith('8') || square.endsWith('1'))) {
        setPromotion({ from: selected, to: square, color: selectedPiece.color });
      } else {
        onMove(selected, square);
        setSelected(null);
      }
      return;
    }
    if (piece && piece.color === chess.turn()) setSelected(square);
    else setSelected(null);
  }

  function choosePromotion(piece: 'q' | 'r' | 'b' | 'n') {
    if (!promotion) return;
    onMove(promotion.from, promotion.to, piece);
    setPromotion(null);
    setSelected(null);
  }

  return (
    <div className="board-wrapper">
    <div className="chessboard" role="grid" aria-label="Tabuleiro de xadrez">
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
            className={`board-square ${(row + column) % 2 ? 'dark' : 'light'}${isSelected ? ' selected' : ''}${isTarget ? ' target' : ''}`}
            onClick={() => clickSquare(square)}
            aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'branca' : 'preta'} ${piece.type}` : ''}`}
          >
            {piece && <span className={piece.color === 'w' ? 'piece white-piece' : 'piece black-piece'}>{glyphs[`${piece.color}${piece.type}`]}</span>}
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
