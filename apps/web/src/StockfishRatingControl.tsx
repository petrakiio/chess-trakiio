interface StockfishRatingControlProps {
  value: string;
  onChange: (value: string) => void;
}

function difficultyLabel(rating: number) {
  if (rating < 400) return 'Iniciante';
  if (rating < 800) return 'Básico';
  if (rating < 1200) return 'Intermediário';
  if (rating < 1800) return 'Avançado';
  if (rating < 2400) return 'Expert';
  return 'Mestre';
}

export default function StockfishRatingControl({ value, onChange }: StockfishRatingControlProps) {
  const rating = Number(value);
  const valid = Number.isInteger(rating) && rating >= 10 && rating <= 2800;

  return <label>Força estimada do Stockfish: <strong>{value || '—'}{valid ? ` · ${difficultyLabel(rating)}` : ''}</strong>
    <input
      aria-label="Rating do Stockfish"
      type="range"
      min="10"
      max="2800"
      step="1"
      value={Number.isFinite(rating) ? Math.min(2800, Math.max(10, rating)) : 10}
      onChange={(event) => onChange(event.target.value)}
    />
    <input
      aria-label="Rating numérico do Stockfish"
      type="number"
      min="10"
      max="2800"
      step="1"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-invalid={!valid}
    />
    <small className="form-hint">Escolha qualquer rating inteiro entre 10 e 2800. O motor combina UCI_Elo, Skill Level e seleção calibrada de lances nos níveis iniciantes; a equivalência com rating humano é aproximada.</small>
  </label>;
}
