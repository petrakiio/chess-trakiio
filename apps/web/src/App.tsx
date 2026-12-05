import { createContext, FormEvent, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import ChessBoard from './ChessBoard';
import StockfishRatingControl from './StockfishRatingControl';
import { api, getAccessToken, restoreSession, setAccessToken } from './api';
import { io } from 'socket.io-client';

interface AuthState {
  ready: boolean;
  signedIn: boolean;
  setSignedIn: (value: boolean) => void;
}
const AuthContext = createContext<AuthState | null>(null);
const NewGameFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface BoardPreferences {
  theme: 'classic' | 'wood' | 'blue';
  pieceSet: 'unicode' | 'letters';
  animationSpeedMs: 100 | 180 | 300;
  coordinates: boolean;
  moveEffects: boolean;
}

const defaultBoardPreferences: BoardPreferences = {
  theme: 'classic',
  pieceSet: 'unicode',
  animationSpeedMs: 180,
  coordinates: true,
  moveEffects: true,
};

function useBoardPreferences() {
  const [preferences, setPreferences] = useState(defaultBoardPreferences);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<BoardPreferences>('/profiles/me/board-preferences')
      .then((value) => { if (active) setPreferences(value); })
      .catch((reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, []);
  return { preferences, error };
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: {
            client_id: string;
            nonce: string;
            callback: (response: { credential: string }) => void;
          }) => void;
          renderButton: (
            element: HTMLElement,
            options: { theme: 'filled_black'; size: 'large'; text: 'continue_with'; shape: 'rectangular'; width: number },
          ) => void;
        };
      };
    };
  }
}
const useAuth = () => {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthContext ausente');
  return auth;
};

function Shell() {
  const { signedIn, setSignedIn } = useAuth();
  const navigate = useNavigate();
  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* local sign-out remains available */ }
    setAccessToken(null);
    setSignedIn(false);
    navigate('/');
  }
  return (
    <main>
      <nav className="nav">
        <Link className="brand" to="/">♞ Chess<span>Trakiio</span></Link>
        <div className="nav-links">
          {signedIn ? <>
            <Link to="/dashboard">Início</Link><Link to="/play">Jogar</Link>
            <Link to="/history">Partidas</Link><Link to="/training">Treinar</Link>
            <Link to="/courses">Cursos</Link><Link to="/sessions">Sessões</Link>
            <Link to="/social">Amigos</Link><Link to="/settings">Perfil e conta</Link>
            <button className="link-button" onClick={logout}>Sair</button>
          </> : <>
            <Link to="/login">Entrar</Link><Link to="/register" className="button small">Criar conta</Link>
          </>}
        </div>
      </nav>
      <Outlet />
    </main>
  );
}

function OnlineMatchmaking() {
  const [gameId, setGameId] = useState('');
  const [status, setStatus] = useState('Encontre um adversário para uma partida rápida de 10 minutos.');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  async function findOpponent() {
    setBusy(true); setError('');
    try {
      const game = await api<{ id: string; status: string }>('/games/matchmaking', { method: 'POST' });
      setGameId(game.id);
      if (game.status === 'ACTIVE') navigate(`/game/${game.id}`);
      else setStatus('Na fila de matchmaking. Esta página avisará quando a partida começar.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha ao entrar na fila'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!gameId) return;
    const timer = window.setInterval(() => {
      api<GameData>(`/games/${gameId}`).then((game) => {
        if (game.status === 'ACTIVE') navigate(`/game/${game.id}`);
      }).catch((reason: Error) => setError(reason.message));
    }, 2500);
    return () => window.clearInterval(timer);
  }, [gameId, navigate]);
  return <section className="play-page"><p className="eyebrow">Matchmaking</p><h2>Partida rápida online</h2><p>{status}</p>{error && <p className="error">{error}</p>}<button className="button" onClick={findOpponent} disabled={busy || Boolean(gameId)}>{busy ? 'Procurando…' : gameId ? 'Aguardando adversário' : 'Encontrar adversário'}</button></section>;
}

function Protected({ children }: { children: React.ReactNode }) {
  const { ready, signedIn } = useAuth();
  if (!ready) return <p className="page-loading">Carregando sessão…</p>;
  return signedIn ? <>{children}</> : <Navigate to="/login" replace />;
}

function Landing() {
  return <section className="hero">
    <div>
      <p className="eyebrow">Xadrez competitivo e educacional</p>
      <h1>Aprenda. Jogue.<br /><em>Evolua.</em></h1>
      <p className="lead">Treine com Stockfish, enfrente desafios e acompanhe sua evolução partida a partida.</p>
      <div className="actions"><Link className="button" to="/register">Começar grátis</Link><Link className="button ghost" to="/play">Jogar</Link></div>
    </div>
    <div className="board-preview" aria-label="Tabuleiro de xadrez">{Array.from({ length: 64 }, (_, i) => <span key={i} className={(Math.floor(i / 8) + i % 8) % 2 ? 'dark' : 'light'} />)}</div>
  </section>;
}

function AuthPage({ register = false }: { register?: boolean }) {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const { setSignedIn } = useAuth();
  const navigate = useNavigate();
  const googleLogin = useCallback(async (credential: string) => {
    setError(''); setBusy(true);
    try {
      const data = await api<{ accessToken: string }>('/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential }),
      }, false);
      setAccessToken(data.accessToken);
      setSignedIn(true);
      navigate('/dashboard');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível entrar com Google');
    } finally { setBusy(false); }
  }, [navigate, setSignedIn]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await api<{ accessToken?: string; verificationRequired?: boolean }>(`/auth/${register ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(register ? { email, username, password } : { email, password }),
      }, false);
      if (data.verificationRequired) {
        setNotice('Conta criada. Verifique seu email para confirmar o cadastro e entrar.');
        return;
      }
      if (!data.accessToken) throw new Error('O servidor não retornou uma sessão válida');
      setAccessToken(data.accessToken);
      setSignedIn(true);
      navigate('/dashboard');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível autenticar');
    } finally { setBusy(false); }
  }
  return <section className="auth-card">
    <p className="eyebrow">{register ? 'Junte-se à comunidade' : 'Acesse sua conta'}</p>
    <h2>{register ? 'Criar conta' : 'Bem-vindo de volta'}</h2>
    <form onSubmit={submit}>
      <label>Email<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      {register && <label>Nome de usuário<input minLength={3} maxLength={20} pattern="[a-zA-Z0-9_-]+" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required /></label>}
      <label>Senha<input type="password" minLength={12} autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      {register && <small className="form-hint">Mínimo de 12 caracteres, com maiúscula, minúscula e número.</small>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="success-card" role="status">{notice}</p>}
      {register && notice && <Link className="inline-link" to="/resend-verification">Reenviar email de confirmação</Link>}
      <button className="button" disabled={busy}>{busy ? 'Aguarde…' : register ? 'Criar conta' : 'Entrar'}</button>
    </form>
    <div className="google-login">
      <span className="muted">ou</span>
      <GoogleLoginButton onCredential={googleLogin} />
    </div>
    {!register && <Link className="inline-link" to="/forgot-password">Esqueci minha senha</Link>}
    <p className="muted">{register ? 'Já tem conta?' : 'Ainda não tem conta?'} <Link className="inline-link" to={register ? '/login' : '/register'}>{register ? 'Entrar' : 'Cadastre-se'}</Link></p>
  </section>;
}

function GoogleLoginButton({ onCredential }: { onCredential: (credential: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  useEffect(() => {
    if (!clientId || !host.current) return;
    let active = true;
    const initialize = async () => {
      try {
        const { nonce } = await api<{ nonce: string }>('/auth/google/nonce', {}, false);
        const render = () => {
          if (!active || !host.current || !window.google) return;
          window.google.accounts.id.initialize({
            client_id: clientId,
            nonce,
            callback: (response) => { if (active) onCredential(response.credential); },
          });
          window.google.accounts.id.renderButton(host.current, {
            theme: 'filled_black',
            size: 'large',
            text: 'continue_with',
            shape: 'rectangular',
            width: Math.min(host.current.clientWidth || 360, 360),
          });
        };
        if (window.google) {
          render();
        } else {
          let script = document.querySelector<HTMLScriptElement>('script[data-google-identity]');
          if (!script) {
            script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client';
            script.async = true;
            script.defer = true;
            script.dataset.googleIdentity = 'true';
            document.head.appendChild(script);
          }
          script.addEventListener('load', render, { once: true });
          script.addEventListener('error', () => {
            if (active) setError('Não foi possível carregar o login Google.');
          }, { once: true });
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Login Google indisponível.');
      }
    };
    void initialize();
    return () => { active = false; };
  }, [clientId, onCredential]);
  if (!clientId) return <p className="muted">Login Google indisponível: configure VITE_GOOGLE_CLIENT_ID.</p>;
  return <div className="google-login-widget">
    <div ref={host} />
    {error && <small className="error" role="alert">{error}</small>}
  </div>;
}

interface DashboardData {
  username: string;
  profile: { rapidRating: number; classicRating: number; aiRating: number } | null;
  ratingHistory: Array<{ ratingAfter: number; createdAt: string }>;
  games: Array<{ id: string; mode: string; status: string; result: string | null; updatedAt: string; moves: number }>;
  stats: { played: number; wins: number; losses: number; draws: number; reviews: number; trainingAttempts: number };
  diagnosis: { reviewedMoves: number; mistakes: number; frequentIssues: Array<{ category: string; count: number; suggestion: string }> };
}

function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<DashboardData>('/games/dashboard').then(setData).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <section className="dashboard"><p className="error">{error}</p></section>;
  if (!data) return <p className="page-loading">Carregando seu progresso…</p>;
  return <section className="dashboard">
    <header className="dashboard-heading"><div><p>Bem-vindo, {data.username}</p><h2>Seu progresso</h2></div><Link className="button" to="/play">Nova partida</Link></header>
    <div className="stats">
      <article><span>Rating contra IA</span><strong>{data.profile?.aiRating ?? '—'}</strong><small>Atualizado após partidas concluídas</small></article>
      <article><span>Partidas</span><strong>{data.stats.played}</strong><small>{data.stats.wins}V · {data.stats.draws}E · {data.stats.losses}D</small></article>
      <article><span>Revisões</span><strong>{data.stats.reviews}</strong><small>{data.diagnosis.reviewedMoves} lances avaliados</small></article>
      <article><span>Treinamentos</span><strong>{data.stats.trainingAttempts}</strong><small>Tentativas registradas</small></article>
    </div>
    <div className="cards">
      <Link to="/play" className="feature-card"><b>Jogar contra Stockfish</b><span>Escolha cor, tempo e nível do motor.</span></Link>
      <Link to="/matchmaking" className="feature-card"><b>Partida online</b><span>Encontre outro jogador para uma partida rápida.</span></Link>
      <Link to="/training" className="feature-card"><b>Treinamento personalizado</b><span>Exercícios derivados das suas revisões.</span></Link>
      <Link to="/courses" className="feature-card"><b>Cursos</b><span>Estude fundamentos e táticas com aulas e quizzes.</span></Link>
    </div>
    <div className="section-heading"><h3>Foco de melhoria</h3></div>
    {data.diagnosis.frequentIssues.length ? data.diagnosis.frequentIssues.map((item) =>
      <article className="notice-card" key={item.category}><b>{item.category}</b><span>{item.count} erros importantes em suas revisões</span><p>{item.suggestion}</p></article>,
    ) : <p className="muted">Jogue e revise mais partidas para identificar padrões consistentes.</p>}
    {data.ratingHistory.length > 1 && <><div className="section-heading"><h3>Evolução do rating contra IA</h3></div><div className="rating-chart"><svg viewBox="0 0 100 50" preserveAspectRatio="none" role="img" aria-label="Evolução do rating">{(() => {
      const ratings = data.ratingHistory.map((entry) => entry.ratingAfter);
      const min = Math.min(...ratings) - 25;
      const range = Math.max(50, Math.max(...ratings) - min + 25);
      const points = ratings.map((rating, index) => `${index * 100 / (ratings.length - 1)},${48 - (rating - min) * 45 / range}`).join(' ');
      return <polyline points={points} />;
    })()}</svg></div></>}
    <div className="section-heading"><h3>Partidas recentes</h3><Link to="/history">Ver histórico</Link></div>
    <GameList games={data.games.slice(0, 5)} />
  </section>;
}

function Play() {
  const [difficulty, setDifficulty] = useState('1200');
  const [gameType, setGameType] = useState<'normal' | 'trainer'>('normal');
  const [playerRatingSource, setPlayerRatingSource] = useState<'platform' | 'manual'>('platform');
  const [playerRating, setPlayerRating] = useState('1200');
  const [platformRating, setPlatformRating] = useState<number | null>(null);
  const [trainerDetail, setTrainerDetail] = useState('STANDARD');
  const [hintFrequency, setHintFrequency] = useState('OCCASIONAL');
  const [showEvaluation, setShowEvaluation] = useState(true);
  const [side, setSide] = useState('white');
  const [timeMs, setTimeMs] = useState(600000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    api<{ profile: { aiRating: number } | null }>('/games/dashboard')
      .then((dashboard) => {
        if (dashboard.profile?.aiRating) {
          setPlatformRating(dashboard.profile.aiRating);
          setPlayerRating(String(dashboard.profile.aiRating));
        }
      })
      .catch(() => setPlatformRating(null));
  }, []);
  async function createGame() {
    const rating = Number(difficulty);
    const minRating = gameType === 'trainer' ? 300 : 10;
    const ownRating = Number(playerRating);
    if (!Number.isInteger(rating) || rating < minRating || rating > 2800) {
      setError(`Escolha um rating inteiro entre ${minRating} e 2800.`);
      return;
    }
    if (gameType === 'trainer' && playerRatingSource === 'manual'
      && (!Number.isInteger(ownRating) || ownRating < 100 || ownRating > 2800)) {
      setError('Informe um rating de referência entre 100 e 2800.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const game = await api<{ id: string }>('/games', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'AI',
          timeMs,
          side,
          difficulty: rating,
          trainerMode: gameType === 'trainer',
          trainerPlayerRating: gameType === 'trainer' && playerRatingSource === 'manual' ? ownRating : undefined,
          trainerDetail,
          trainerHintFrequency: hintFrequency,
          trainerShowEvaluation: showEvaluation,
        }),
      });
      navigate(`/game/${game.id}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha ao criar partida'); }
    finally { setBusy(false); }
  }
  return <section className="play-page">
    <p className="eyebrow">Desafio solo</p><h2>Jogar contra Stockfish</h2>
    <div className="setup-card">
      <label>Experiência da partida
        <select value={gameType} onChange={(event) => {
          const next = event.target.value as 'normal' | 'trainer';
          setGameType(next);
          if (next === 'trainer' && Number(difficulty) < 300) setDifficulty('300');
        }}>
          <option value="normal">Partida normal</option>
          <option value="trainer">Partida com Treinador</option>
        </select>
      </label>
      <StockfishRatingControl
        value={difficulty}
        onChange={setDifficulty}
        minRating={gameType === 'trainer' ? 300 : 10}
      />
      {gameType === 'trainer' && <>
        <label>Rating de referência do jogador
          <select value={playerRatingSource} onChange={(event) => setPlayerRatingSource(event.target.value as 'platform' | 'manual')}>
            <option value="platform">Usar rating atual da plataforma {platformRating ? `(${platformRating})` : '(1200 inicial)'}</option>
            <option value="manual">Informar manualmente</option>
          </select>
        </label>
        {playerRatingSource === 'manual' && <label>Meu rating estimado
          <input type="number" min="100" max="2800" step="1" value={playerRating} onChange={(event) => setPlayerRating(event.target.value)} />
        </label>}
        <label>Detalhamento das explicações
          <select value={trainerDetail} onChange={(event) => setTrainerDetail(event.target.value)}>
            <option value="BRIEF">Breve</option><option value="STANDARD">Padrão</option><option value="DETAILED">Detalhado</option>
          </select>
        </label>
        <label>Frequência das dicas
          <select value={hintFrequency} onChange={(event) => setHintFrequency(event.target.value)}>
            <option value="RARE">Baixa</option><option value="OCCASIONAL">Moderada</option><option value="FREQUENT">Frequente</option>
          </select>
        </label>
        <label className="check-label"><input type="checkbox" checked={showEvaluation} onChange={(event) => setShowEvaluation(event.target.checked)} /> Mostrar avaliação</label>
      </>}
      <label>Suas peças<select value={side} onChange={(e) => setSide(e.target.value)}><option value="white">Brancas</option><option value="black">Pretas</option><option value="random">Aleatórias</option></select></label>
      <label>Modalidade e tempo
        <select value={timeMs} onChange={(e) => setTimeMs(Number(e.target.value))}>
          {gameType === 'trainer' && <option value={0}>Sem tempo</option>}
          <option value={300000}>Rápida · 5 minutos</option><option value={600000}>Rápida · 10 minutos</option>
          <option value={900000}>Clássica · 15 minutos</option><option value={1800000}>Clássica · 30 minutos</option>
        </select>
      </label>
      {error && <p className="error">{error}</p>}
      <button className="button" onClick={createGame} disabled={busy || !Number.isInteger(Number(difficulty)) || Number(difficulty) < (gameType === 'trainer' ? 300 : 10) || Number(difficulty) > 2800 || (gameType === 'trainer' && playerRatingSource === 'manual' && (!Number.isInteger(Number(playerRating)) || Number(playerRating) < 100 || Number(playerRating) > 2800))}>{busy ? 'Iniciando…' : 'Começar partida'}</button>
    </div>
  </section>;
}

interface GameData {
  id: string;
  mode: string;
  status: string;
  fen: string;
  result: string | null;
  whiteId: string | null;
  blackId: string | null;
  difficulty: number;
  trainerMode: boolean;
  trainerPlayerRating: number;
  trainerDetail: string;
  trainerHintFrequency: string;
  trainerShowEvaluation: boolean;
  engineThinking: boolean;
  engineError: string | null;
  positionVersion: number;
  whiteTimeMs: number;
  blackTimeMs: number;
  lastMoveAt: string | null;
  updatedAt: string;
  moves: Array<{ san: string; ply: number; fenBefore: string; fenAfter: string }>;
}

interface TrainerFeedback {
  status: string;
  analysis: null | {
    ply: number;
    classification: string;
    category: string;
    moveSan: string;
    bestSan: string;
    threatSan: string;
    evaluationCp: number | null;
    lossCp: number;
    hint: string;
    hintLevel: number;
    playerMove: boolean;
  };
  playerMove?: TrainerFeedback['analysis'];
}

interface TrainerProgressItem {
  category: string;
  total: number;
  mistakes: number;
  results: Record<string, number>;
}

function GamePage() {
  const { id = '' } = useParams();
  const { preferences, error: preferencesError } = useBoardPreferences();
  const [game, setGame] = useState<GameData | null>(null);
  const [busy, setBusy] = useState(false);
  const [takingBack, setTakingBack] = useState(false);
  const [error, setError] = useState('');
  const [trainerFeedback, setTrainerFeedback] = useState<TrainerFeedback | null>(null);
  const [trainerHintLevel, setTrainerHintLevel] = useState(0);
  const [trainerError, setTrainerError] = useState('');
  const [trainerProgress, setTrainerProgress] = useState<TrainerProgressItem[]>([]);
  const [tick, setTick] = useState(Date.now());
  const [clockOrigin, setClockOrigin] = useState(Date.now());
  const [clocks, setClocks] = useState({ white: 0, black: 0 });
  useEffect(() => {
    api<GameData>(`/games/${id}`).then((current) => {
      setGame(current); setClocks({ white: current.whiteTimeMs, black: current.blackTimeMs });
      setClockOrigin(current.lastMoveAt ? new Date(current.lastMoveAt).getTime() : Date.now());
    }).catch((e: Error) => setError(e.message));
  }, [id]);
  useEffect(() => {
    if (game?.status !== 'WAITING' && game?.status !== 'ACTIVE') return;
    const timer = window.setInterval(() => {
      api<GameData>(`/games/${id}`).then((current) => {
        setGame((previous) => previous && previous.positionVersion > current.positionVersion ? previous : current);
        if (game.status === 'WAITING' && current.status === 'ACTIVE') {
          setClocks({ white: current.whiteTimeMs, black: current.blackTimeMs });
          setClockOrigin(Date.now());
        }
      }).catch((e: Error) => setError(e.message));
    }, game.engineThinking ? 400 : 2500);
    return () => window.clearInterval(timer);
  }, [game?.status, game?.engineThinking, id]);
  useEffect(() => {
    if (!game?.trainerMode) return;
    const fetchFeedback = () => api<TrainerFeedback>(`/games/${id}/trainer?level=${trainerHintLevel}`)
      .then(setTrainerFeedback)
      .catch((reason: Error) => setTrainerError(reason.message));
    fetchFeedback();
    const timer = window.setInterval(fetchFeedback, 1800);
    return () => window.clearInterval(timer);
  }, [game?.trainerMode, game?.moves.length, trainerHintLevel, id]);
  useEffect(() => {
    if (!game?.trainerMode) return;
    api<TrainerProgressItem[]>('/games/training/progress')
      .then(setTrainerProgress)
      .catch((reason: Error) => setTrainerError(reason.message));
  }, [game?.trainerMode, game?.moves.length, trainerFeedback?.status, trainerFeedback?.analysis?.ply]);
  useEffect(() => setTrainerHintLevel(0), [game?.moves.length]);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const playerIsWhite = game?.whiteId === getAccessTokenUserId() || game?.blackId === null;
  const currentTurn = game?.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const liveClocks = useMemo(() => {
    if (!game || game.status !== 'ACTIVE') return clocks;
    const elapsed = currentTurn === 'white' ? tick - clockOrigin : 0;
    const blackElapsed = currentTurn === 'black' ? tick - clockOrigin : 0;
    return { white: Math.max(0, clocks.white - elapsed), black: Math.max(0, clocks.black - blackElapsed) };
  }, [game, clocks, currentTurn, clockOrigin, tick]);

  async function move(from: string, to: string, promotion?: string) {
    if (!game || busy || game.status !== 'ACTIVE') return;
    setBusy(true); setError('');
    try {
      const result = await api<{
        fen: string;
        status: string;
        result: string | null;
        whiteTimeMs: number;
        blackTimeMs: number;
        positionVersion: number;
        engineThinking: boolean;
        engineError: string | null;
        moves: Array<{ san: string; fen: string }>;
      }>(`/games/${id}/moves`, {
        method: 'POST', body: JSON.stringify({ from, to, promotion }),
      });
      const confirmedMove = result.moves[0];
      if (!confirmedMove) throw new Error('O servidor não confirmou o lance realizado');
      setGame((current) => {
        if (!current || current.id !== game.id || current.positionVersion >= result.positionVersion) return current;
        return {
          ...current,
          fen: result.fen,
          status: result.status,
          result: result.result,
          whiteTimeMs: result.whiteTimeMs,
          blackTimeMs: result.blackTimeMs,
          positionVersion: result.positionVersion,
          engineThinking: result.engineThinking,
          engineError: result.engineError,
          lastMoveAt: new Date().toISOString(),
          moves: [...current.moves, {
            ply: current.moves.length + 1,
            san: confirmedMove.san,
            fenBefore: current.fen,
            fenAfter: result.fen,
          }],
        };
      });
      setClocks({ white: result.whiteTimeMs, black: result.blackTimeMs });
      setClockOrigin(Date.now());
      if (result.status !== 'ACTIVE') window.location.assign(`/review/${id}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Lance não realizado'); }
    finally { setBusy(false); }
  }
  async function resign() {
    if (!game) return;
    try {
      await api(`/games/${id}/resign`, { method: 'POST' });
      window.location.assign(`/review/${id}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível abandonar'); }
  }
  async function retryEngine() {
    if (!game) return;
    setError('');
    try {
      await api(`/games/${id}/engine/retry`, { method: 'POST' });
      setGame(await api<GameData>(`/games/${id}`));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível reiniciar o motor'); }
  }
  async function takeback() {
    if (!game || takingBack) return;
    setTakingBack(true);
    setError('');
    try {
      const restored = await api<GameData>(`/games/${id}/takeback`, { method: 'POST' });
      setGame(restored);
      setClocks({ white: restored.whiteTimeMs, black: restored.blackTimeMs });
      setClockOrigin(restored.lastMoveAt ? new Date(restored.lastMoveAt).getTime() : Date.now());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível voltar o lance');
    } finally { setTakingBack(false); }
  }
  if (error && !game) return <section className="play-page"><p className="error">{error}</p></section>;
  if (!game) return <p className="page-loading">Carregando partida…</p>;
  const isPlayersTurn = currentTurn === (playerIsWhite ? 'white' : 'black');
  const playerColor = playerIsWhite ? 'white' : 'black';
  const opponentColor = playerIsWhite ? 'black' : 'white';
  const isAiGame = game.mode === 'AI';
  const difficulty = game.difficulty;
  const hasClock = game.mode !== 'UNTIMED' && !(game.mode === 'AI' && game.whiteTimeMs === 0 && game.blackTimeMs === 0);
  const hasPlayerMove = game.moves.some((move) =>
    (move.ply % 2 === 1 ? 'white' : 'black') === playerColor,
  );
  const moveRows = game.moves.reduce<Array<{ number: number; white: string; black: string }>>((rows, move) => {
    const index = Math.floor((move.ply - 1) / 2);
    rows[index] ??= { number: index + 1, white: '', black: '' };
    rows[index][move.ply % 2 ? 'white' : 'black'] = move.san;
    return rows;
  }, []);

  function playerCard(color: 'white' | 'black', isPlayer: boolean) {
    const colorName = color === 'white' ? 'Brancas' : 'Pretas';
    const name = isPlayer ? 'Você' : isAiGame ? `Stockfish · ${difficulty}` : 'Adversário';
    const time = color === 'white' ? liveClocks.white : liveClocks.black;
    return <div className={`player-card ${currentTurn === color ? 'active' : ''}`} key={color}>
      <span className={`player-piece ${color}`} aria-hidden="true">{color === 'white' ? '♔' : '♚'}</span>
      <span className="player-details"><strong>{name}</strong><small>{colorName}{isPlayer ? ' · Você' : ''}</small></span>
      {hasClock && <strong className="player-clock">{formatTime(time)}</strong>}
    </div>;
  }

  const trainerClassification: Record<string, string> = {
    best: 'Melhor lance',
    excellent: 'Excelente',
    good: 'Bom',
    inaccuracy: 'Imprecisão',
    mistake: 'Erro',
    blunder: 'Erro grave',
    opponent: 'Lance do adversário',
  };
  const latestTrainerAnalysis = trainerFeedback?.analysis;
  const playerTrainerAnalysis = trainerFeedback?.playerMove;

  return <section className="game-layout">
    <div className="game-board-column">
      <div className="game-topline">
        <span className="game-mode-label">{!hasClock ? 'Sem relógio' : game.trainerMode ? 'Partida com Treinador' : game.mode}</span>
        <span>{game.status === 'ACTIVE' ? isPlayersTurn ? 'Sua vez' : 'Vez do adversário' : game.status === 'WAITING' ? 'Aguardando adversário' : `Resultado ${game.result ?? ''}`}</span>
      </div>
      {playerCard(opponentColor, false)}
      <ChessBoard
        fen={game.fen}
        moves={game.moves}
        lastMove={game.moves.length ? game.moves[game.moves.length - 1] : null}
        orientation={playerIsWhite ? 'white' : 'black'}
        disabled={busy || game.engineThinking || !isPlayersTurn || game.status !== 'ACTIVE'}
        theme={preferences.theme}
        pieceSet={preferences.pieceSet}
        animationDurationMs={preferences.animationSpeedMs}
        showCoordinates={preferences.coordinates}
        showMoveEffects={preferences.moveEffects}
        onMove={move}
      />
      {playerCard(playerColor, true)}
      {error && <p className="error" role="alert">{error}</p>}
      {preferencesError && <p className="error" role="alert">Preferências do tabuleiro: {preferencesError}</p>}
    </div>
    <aside className="game-panel">
      <h2>{game.status === 'WAITING' ? 'Aguardando adversário…'
        : game.status === 'ACTIVE' ? busy ? 'Enviando seu lance…'
          : game.engineThinking ? 'Stockfish está pensando…'
            : game.engineError ? 'Stockfish precisa tentar novamente'
              : isPlayersTurn ? 'Sua vez' : 'Vez do adversário'
          : `Partida encerrada · ${game.result ?? ''}`}</h2>
      {game.engineThinking && <div className="engine-thinking" role="status"><span className="thinking-spinner" /> Calculando uma resposta para esta posição…</div>}
      {game.engineError && <><p className="error">{game.engineError}</p><button className="button" onClick={retryEngine}>Tentar resposta novamente</button></>}
      {game.trainerMode && <details className="trainer-panel" open>
        <summary>Treinador</summary>
        {trainerError && <p className="error" role="alert">{trainerError}</p>}
        {!latestTrainerAnalysis && <p className="muted">{trainerFeedback?.status === 'FAILED'
          ? 'A análise não ficou disponível. O jogo continua normalmente.'
          : 'Analisando as posições em segundo plano…'}</p>}
        {latestTrainerAnalysis && <>
          <div className="trainer-feedback">
            <span className={`move-grade grade-${latestTrainerAnalysis.classification}`}>
              {trainerClassification[latestTrainerAnalysis.classification] ?? latestTrainerAnalysis.classification}
            </span>
            <p>{latestTrainerAnalysis.playerMove ? `Seu lance: ${latestTrainerAnalysis.moveSan}` : `Stockfish jogou ${latestTrainerAnalysis.moveSan}`}</p>
            <p>{latestTrainerAnalysis.hint}</p>
            {latestTrainerAnalysis.evaluationCp !== null && <small>Avaliação após o lance (sua perspectiva): {(latestTrainerAnalysis.evaluationCp / 100).toFixed(2)}</small>}
            <div className="trainer-actions">
              <button className="button ghost" onClick={() => setTrainerHintLevel((level) => level === 0
                ? game.trainerHintFrequency === 'RARE' ? 1 : 2
                : Math.min(2, level + 1))}
                disabled={trainerHintLevel >= 2 || (trainerHintLevel === 0 && game.trainerHintFrequency === 'FREQUENT')}>
                {trainerHintLevel <= 1 ? 'Pedir uma dica' : 'Ver outra dica'}
              </button>
              <button className="button ghost" onClick={() => setTrainerHintLevel(3)} disabled={trainerHintLevel >= 3}>Ver explicação completa</button>
            </div>
          </div>
          {playerTrainerAnalysis && playerTrainerAnalysis !== latestTrainerAnalysis && <div className="trainer-feedback">
            <strong>Seu último lance: {trainerClassification[playerTrainerAnalysis.classification] ?? playerTrainerAnalysis.classification}</strong>
            <p>{playerTrainerAnalysis.moveSan} · {playerTrainerAnalysis.hint}</p>
          </div>}
          {trainerProgress.length > 0 && <div className="trainer-progress">
            <strong>Padrões observados nas partidas com Treinador</strong>
            {trainerProgress.map((item) => <span key={item.category}>
              {item.category === 'check' ? 'Xeques' : item.category === 'capture' ? 'Capturas' : item.category === 'calculation' ? 'Cálculo' : item.category}
              : {item.mistakes} imprecisões/erros em {item.total} lances analisados
            </span>)}
          </div>}
        </>}
      </details>}
      {isAiGame && game.status === 'ACTIVE' && <button className="button ghost" onClick={takeback} disabled={!hasPlayerMove || busy || takingBack}>
        {takingBack ? 'Restaurando posição…' : 'Desfazer meu último turno'}
      </button>}
      <section className="move-history" aria-labelledby="move-history-title">
        <h3 id="move-history-title">Histórico de lances</h3>
        <div className="move-table-scroll">
          <table className="move-table">
            <thead><tr><th scope="col">#</th><th scope="col">Brancas</th><th scope="col">Pretas</th></tr></thead>
            <tbody>{moveRows.length ? moveRows.map((row) => <tr key={row.number}>
              <th scope="row">{row.number}.</th><td>{row.white || '—'}</td><td>{row.black || '—'}</td>
            </tr>) : <tr><td colSpan={3} className="empty-moves">Nenhum lance ainda</td></tr>}</tbody>
          </table>
        </div>
      </section>
      {game.status === 'ACTIVE' ? <button className="button ghost" onClick={resign}>Abandonar partida</button> : <Link className="button" to={`/review/${id}`}>Abrir revisão</Link>}
    </aside>
  </section>;
}

function getAccessTokenUserId() {
  const token = getAccessToken();
  if (!token) return '';
  try { return JSON.parse(atob(token.split('.')[1])).sub as string; } catch { return ''; }
}

function formatTime(ms: number) {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface ReviewEntry {
  ply: number; san: string; playedUci: string; bestUci: string; bestSan: string;
  evaluationBeforeCp: number; lossCp: number; classification: string;
  principalVariation: string[]; fenBefore: string; explanation: string;
}

function ReviewPage() {
  const { id = '' } = useParams();
  const { preferences, error: preferencesError } = useBoardPreferences();
  const [moves, setMoves] = useState<ReviewEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function load() {
      try {
        const data = await api<ReviewEntry[] | { status: string }>(`/games/${id}/review`);
        if (!active) return;
        if (Array.isArray(data)) setMoves(data);
        else if (data.status === 'PENDING') timer = window.setTimeout(load, 3000);
        else setError(data.status === 'FAILED' ? 'A análise falhou. Atualize para tentar novamente.' : data.status);
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : 'Falha na revisão'); }
    }
    void load();
    return () => { active = false; if (timer) window.clearTimeout(timer); };
  }, [id]);
  if (error) return <section className="play-page"><p className="error">{error}</p></section>;
  if (!moves) return <p className="page-loading">Stockfish está analisando a partida. A revisão será exibida assim que estiver pronta…</p>;
  const current = moves[index];
  const chartPoints = moves.map((move, moveIndex) => {
    const whiteScore = (move.ply % 2 ? move.evaluationBeforeCp : -move.evaluationBeforeCp);
    const normalized = Math.max(-1000, Math.min(1000, whiteScore));
    const x = moves.length === 1 ? 50 : moveIndex * 100 / (moves.length - 1);
    const y = 50 - normalized / 20;
    return `${x},${y}`;
  }).join(' ');
  return <section className="review-layout">
    <div>
      <p className="eyebrow">Revisão Stockfish</p><h2>Análise da partida</h2>
      {preferencesError && <p className="error" role="alert">Preferências do tabuleiro: {preferencesError}</p>}
      <ChessBoard
        fen={current?.fenBefore ?? NewGameFen}
        disabled
        theme={preferences.theme}
        pieceSet={preferences.pieceSet}
        animationDurationMs={preferences.animationSpeedMs}
        showCoordinates={preferences.coordinates}
        showMoveEffects={preferences.moveEffects}
        onMove={() => undefined}
      />
    </div>
    <aside className="review-panel">
      <div className="review-score">{current ? `${(current.evaluationBeforeCp / 100).toFixed(1)}` : '0.0'}</div>
      <h3>{current?.classification ?? 'Partida sem lances'}</h3>
      <p>{current?.explanation}</p>
      {current && <><p><b>Jogou:</b> {current.san} · <b>Melhor:</b> {current.bestSan}</p><p><b>Variação:</b> {current.principalVariation.join(' ')}</p></>}
      <h3>Avaliação (perspectiva das brancas)</h3>
      <div className="evaluation-graph"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Gráfico da avaliação da partida"><line x1="0" y1="50" x2="100" y2="50" /><polyline points={chartPoints} /></svg></div>
      <div className="review-nav"><button className="button ghost" disabled={index <= 0} onClick={() => setIndex(index - 1)}>Anterior</button><span>{index + 1} / {Math.max(moves.length, 1)}</span><button className="button ghost" disabled={index >= moves.length - 1} onClick={() => setIndex(index + 1)}>Próximo</button></div>
      <div className="evaluation-list">{moves.map((move, moveIndex) => <button key={move.ply} className={index === moveIndex ? 'selected-review' : ''} onClick={() => setIndex(moveIndex)}>{Math.ceil(move.ply / 2)}{move.ply % 2 ? '.' : '...'} {move.san}<span>{move.classification}</span></button>)}</div>
      <Link to="/training" className="button">Treinar pontos fracos</Link>
    </aside>
  </section>;
}

function History() {
  const [games, setGames] = useState<DashboardData['games'] | null>(null);
  useEffect(() => { api<DashboardData['games']>('/games').then(setGames).catch(() => setGames([])); }, []);
  if (!games) return <p className="page-loading">Carregando histórico…</p>;
  return <section className="dashboard"><h2>Histórico de partidas</h2><GameList games={games} /></section>;
}

function GameList({ games }: { games: DashboardData['games'] }) {
  if (!games.length) return <p className="muted">Ainda não há partidas registradas.</p>;
  return <div className="game-list">{games.map((game) => <article key={game.id}>
    <div><b>{game.mode === 'AI' ? 'Contra Stockfish' : game.mode}</b><span>{game.status === 'ACTIVE' ? 'Em andamento' : game.result ?? game.status} · {game.moves} lances</span></div>
    <Link to={game.status === 'ACTIVE' ? `/game/${game.id}` : `/review/${game.id}`} className="inline-link">{game.status === 'ACTIVE' ? 'Continuar' : 'Revisar'}</Link>
  </article>)}</div>;
}

interface Exercise {
  sourceGameId: string; ply: number; fen: string; category: string; objective: string; hints: string[];
}
function Training() {
  const { preferences, error: preferencesError } = useBoardPreferences();
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [hint, setHint] = useState(0);
  const [answer, setAnswer] = useState<{ correct: boolean; solution: string; explanation: string } | null>(null);
  const [startedAt] = useState(Date.now());
  const [error, setError] = useState('');
  useEffect(() => { api<Exercise | null>('/games/training/exercise').then(setExercise).catch((e: Error) => setError(e.message)); }, []);
  async function submit(from: string, to: string, promotion?: string) {
    if (!exercise || answer) return;
    try {
      const response = await api<{ correct: boolean; solution: string; explanation: string }>('/games/training/attempt', {
        method: 'POST', body: JSON.stringify({
          gameId: exercise.sourceGameId,
          ply: exercise.ply,
          moveUci: `${from}${to}${promotion ?? ''}`,
          elapsedMs: Date.now() - startedAt,
        }),
      });
      setAnswer(response);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível verificar'); }
  }
  if (error) return <section className="play-page"><p className="error">{error}</p></section>;
  if (!exercise) return <section className="play-page"><h2>Treinamento adaptativo</h2><p>Finalize e revise partidas para gerar exercícios personalizados.</p><Link className="button" to="/play">Jogar contra Stockfish</Link></section>;
  return <section className="training-layout">
    <div>
      <p className="eyebrow">Exercício personalizado · {exercise.category}</p><h2>{exercise.objective}</h2>
      {preferencesError && <p className="error" role="alert">Preferências do tabuleiro: {preferencesError}</p>}
      <ChessBoard
        fen={exercise.fen}
        disabled={Boolean(answer)}
        theme={preferences.theme}
        pieceSet={preferences.pieceSet}
        animationDurationMs={preferences.animationSpeedMs}
        showCoordinates={preferences.coordinates}
        showMoveEffects={preferences.moveEffects}
        onMove={submit}
      />
    </div>
    <aside className="review-panel">
      <h3>Encontre o lance</h3><p>Selecione uma peça e depois sua casa de destino.</p>
      {!answer && <><button className="button ghost" onClick={() => setHint(Math.min(hint + 1, exercise.hints.length))}>Pedir dica ({hint}/{exercise.hints.length})</button>{hint > 0 && <p className="notice-card">{exercise.hints[hint - 1]}</p>}</>}
      {answer && <div className={answer.correct ? 'success-card' : 'notice-card'}><b>{answer.correct ? 'Correto!' : `Resposta: ${answer.solution}`}</b><p>{answer.explanation}</p></div>}
      {answer && <Link to="/training" className="button">Concluir</Link>}
    </aside>
  </section>;
}

function Sessions() {
  const [sessions, setSessions] = useState<Array<{ id: string; createdAt: string; expiresAt: string }> | null>(null);
  const [error, setError] = useState('');
  const load = async () => {
    try { setSessions(await api<Array<{ id: string; createdAt: string; expiresAt: string }>>('/auth/sessions')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao carregar sessões'); }
  };
  useEffect(() => { void load(); }, []);
  async function revoke(id: string) {
    try { await api(`/auth/sessions/${id}`, { method: 'DELETE' }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao revogar sessão'); }
  }
  return <section className="dashboard"><h2>Sessões ativas</h2>{error && <p className="error">{error}</p>}
    {!sessions ? <p>Carregando sessões…</p> : sessions.map((session) => <article className="notice-card" key={session.id}><span>Iniciada: {new Date(session.createdAt).toLocaleString()}</span><span>Expira: {new Date(session.expiresAt).toLocaleString()}</span><button className="button ghost" onClick={() => revoke(session.id)}>Revogar</button></article>)}
  </section>;
}

interface Course {
  slug: string; title: string; level: string; lesson: string; completed?: boolean;
}
interface CourseDetail extends Course { question: string; options: string[]; }
function Courses() {
  const [courses, setCourses] = useState<Course[] | null>(null);
  useEffect(() => { api<Course[]>('/courses').then(setCourses).catch(() => setCourses([])); }, []);
  if (!courses) return <p className="page-loading">Carregando cursos…</p>;
  return <section className="dashboard"><p className="eyebrow">Aprendizado</p><h2>Cursos de xadrez</h2><div className="cards">{courses.map((course) =>
    <Link to={`/courses/${course.slug}`} className="feature-card" key={course.slug}><small>{course.level}{course.completed ? ' · Concluído' : ''}</small><b>{course.title}</b><span>{course.lesson.slice(0, 130)}…</span></Link>,
  )}</div></section>;
}

function CourseLesson() {
  const { slug = '' } = useParams();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  const [completed, setCompleted] = useState(false);
  useEffect(() => { api<CourseDetail>(`/courses/${slug}`).then(setCourse).catch((e: Error) => setFeedback(e.message)); }, [slug]);
  async function submit() {
    if (choice === null) return;
    try {
      const result = await api<{ completed: boolean; feedback: string }>(`/courses/${slug}/answer`, {
        method: 'POST', body: JSON.stringify({ answer: choice }),
      });
      setFeedback(result.feedback);
      setCompleted(result.completed);
    } catch (reason) { setFeedback(reason instanceof Error ? reason.message : 'Falha ao enviar resposta'); }
  }
  if (!course) return <p className="page-loading">Carregando aula…</p>;
  return <section className="auth-card course-lesson"><p className="eyebrow">{course.level}</p><h2>{course.title}</h2><p>{course.lesson}</p><h3>{course.question}</h3>
    <div className="course-options">{course.options.map((option, index) => <label key={option}><input type="radio" name="course-answer" checked={choice === index} onChange={() => setChoice(index)} />{option}</label>)}</div>
    <button className="button" disabled={choice === null || completed} onClick={submit}>{completed ? 'Aula concluída' : 'Verificar resposta'}</button>
    {feedback && <p className={completed ? 'success-card' : 'notice-card'}>{feedback}</p>}
    <Link className="inline-link" to="/courses">Voltar aos cursos</Link>
  </section>;
}

function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }, false);
      setMessage('Se a recuperação estiver habilitada, você receberá instruções no email.');
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : 'Recuperação indisponível'); }
  }
  return <section className="auth-card"><h2>Recuperar senha</h2><form onSubmit={submit}><label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label><button className="button">Enviar instruções</button></form>{message && <p className="notice-card">{message}</p>}</section>;
}

function ResetPassword() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) }, false);
      setMessage('Senha alterada. Você já pode entrar com a nova senha.');
      window.setTimeout(() => navigate('/login'), 1500);
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : 'Link inválido ou expirado'); }
  }
  return <section className="auth-card"><h2>Definir nova senha</h2><form onSubmit={submit}><label>Nova senha<input type="password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} required /></label><small className="form-hint">Mínimo de 12 caracteres, com maiúscula, minúscula e número.</small><button className="button">Salvar senha</button></form>{message && <p className="notice-card">{message}</p>}</section>;
}

function VerifyEmail() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [message, setMessage] = useState('Verificando email…');
  useEffect(() => {
    api('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }, false)
      .then(() => setMessage('Email confirmado. Você já pode entrar.'))
      .catch((reason: Error) => setMessage(reason.message));
  }, [token]);
  return <section className="auth-card"><h2>Verificação de email</h2><p>{message}</p><Link className="button" to="/login">Ir para login</Link></section>;
}

function ResendVerification() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email }) }, false);
      setMessage('Se a conta precisar de confirmação, um novo email será enviado.');
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : 'Envio de email indisponível'); }
  }
  return <section className="auth-card"><h2>Reenviar confirmação</h2><form onSubmit={submit}><label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label><button className="button">Enviar confirmação</button></form>{message && <p className="notice-card">{message}</p>}</section>;
}

interface AccountSettingsData {
  email: string;
  username: string;
  providers: Array<{ provider: string }>;
  boardPreferences: BoardPreferences;
  profile: {
    displayName: string | null;
    avatarUrl: string | null;
    bio: string | null;
    country: string | null;
    language: string;
    timezone: string;
  } | null;
  privacy: {
    profilePublic: boolean;
    showCountry: boolean;
    showStatistics: boolean;
    showGameHistory: boolean;
    allowFriendRequests: boolean;
    allowGameInvitations: boolean;
  };
  notificationPreferences: {
    inApp: boolean;
    email: boolean;
    friendRequests: boolean;
    gameInvitations: boolean;
    performanceReports: boolean;
    trainingReminders: boolean;
    friendOnline: boolean;
  };
}

function Settings() {
  const [settings, setSettings] = useState<AccountSettingsData | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [boardPreferencesBusy, setBoardPreferencesBusy] = useState(false);
  useEffect(() => {
    api<AccountSettingsData>('/profiles/me/settings').then(setSettings)
      .catch((reason: Error) => setError(reason.message));
  }, []);

  async function save<T extends object>(path: string, value: T, success: string) {
    setError(''); setMessage('');
    try {
      await api(path, { method: 'PATCH', body: JSON.stringify(value) });
      setMessage(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar as alterações');
    }
  }
  const linkGoogle = useCallback(async (credential: string) => {
    setError(''); setMessage('');
    try {
      await api('/auth/google/link', { method: 'POST', body: JSON.stringify({ credential }) });
      setSettings(await api<AccountSettingsData>('/profiles/me/settings'));
      setMessage('Conta Google vinculada.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível vincular o Google');
    }
  }, []);
  async function unlinkGoogle() {
    setError(''); setMessage('');
    try {
      await api('/auth/google/link', { method: 'DELETE' });
      setSettings(await api<AccountSettingsData>('/profiles/me/settings'));
      setMessage('Conta Google desvinculada.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desvincular o Google');
    }
  }
  async function uploadAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('avatar', file);
    setAvatarBusy(true); setError(''); setMessage('');
    try {
      await api('/profiles/me/avatar', { method: 'POST', body: form });
      setSettings(await api<AccountSettingsData>('/profiles/me/settings'));
      setMessage('Avatar atualizado.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar o avatar');
    } finally {
      setAvatarBusy(false);
      input.value = '';
    }
  }
  async function removeAvatar() {
    setError(''); setMessage('');
    try {
      await api('/profiles/me/avatar', { method: 'DELETE' });
      setSettings(await api<AccountSettingsData>('/profiles/me/settings'));
      setMessage('Avatar removido.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível remover o avatar');
    }
  }
  async function saveBoardPreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const theme = form.get('theme');
    const pieceSet = form.get('pieceSet');
    const animationSpeedMs = Number(form.get('animationSpeedMs'));
    if ((theme !== 'classic' && theme !== 'wood' && theme !== 'blue')
      || (pieceSet !== 'unicode' && pieceSet !== 'letters')
      || (animationSpeedMs !== 100 && animationSpeedMs !== 180 && animationSpeedMs !== 300)) {
      setError('Selecione valores válidos para as preferências do tabuleiro.');
      return;
    }
    const next: BoardPreferences = {
      theme,
      pieceSet,
      animationSpeedMs,
      coordinates: form.has('coordinates'),
      moveEffects: form.has('moveEffects'),
    };
    setBoardPreferencesBusy(true);
    setError(''); setMessage('');
    try {
      const saved = await api<BoardPreferences>('/profiles/me/board-preferences', {
        method: 'PATCH',
        body: JSON.stringify(next),
      });
      setSettings((current) => current ? { ...current, boardPreferences: saved } : current);
      setMessage('Preferências do tabuleiro salvas.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar as preferências do tabuleiro');
    } finally { setBoardPreferencesBusy(false); }
  }

  if (error && !settings) return <section className="dashboard"><p className="error">{error}</p></section>;
  if (!settings) return <p className="page-loading">Carregando configurações…</p>;

  const profile = settings.profile ?? {
    displayName: null, avatarUrl: null, bio: null, country: null,
    language: 'pt-BR', timezone: 'America/Sao_Paulo',
  };
  const checkbox = <T extends object>(
    key: keyof T,
    label: string,
    value: T,
    update: (next: T) => void,
  ) => (
    <label className="setting-toggle" key={String(key)}>
      <input
        type="checkbox"
        checked={Boolean(value[key])}
        onChange={(event) => update({ ...value, [key]: event.target.checked })}
      />
      {label}
    </label>
  );

  return <section className="dashboard settings-layout">
    <header className="dashboard-heading">
      <div><p>Conta</p><h2>Perfil e preferências</h2></div>
      <Link className="button ghost" to={`/u/${encodeURIComponent(settings.username)}`}>Ver perfil público</Link>
    </header>
    {message && <p className="success-card" role="status">{message}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <form className="settings-card" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void save('/profiles/me', {
        displayName: String(form.get('displayName') || '') || null,
        avatarUrl: String(form.get('avatarUrl') || '') || null,
        bio: String(form.get('bio') || '') || null,
        country: String(form.get('country') || '').toUpperCase() || null,
        language: String(form.get('language') || 'pt-BR'),
        timezone: String(form.get('timezone') || 'America/Sao_Paulo'),
      }, 'Perfil atualizado.');
    }}>
      <h3>Dados do perfil</h3>
      <p className="muted">{settings.email} · <Link className="inline-link" to={`/u/${encodeURIComponent(settings.username)}`}>@{settings.username}</Link></p>
      <label>Nome de exibição<input name="displayName" maxLength={40} defaultValue={profile.displayName ?? ''} /></label>
      <label>URL segura do avatar<input name="avatarUrl" type="url" placeholder="https://…" defaultValue={profile.avatarUrl ?? ''} /></label>
      <label>Enviar avatar (JPEG, PNG ou WebP; até 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadAvatar} disabled={avatarBusy} /></label>
      {profile.avatarUrl && <button className="button ghost" type="button" onClick={() => void removeAvatar()}>Remover avatar atual</button>}
      <label>Sobre você<textarea name="bio" maxLength={280} defaultValue={profile.bio ?? ''} /></label>
      <div className="settings-fields">
        <label>País (código ISO)<input name="country" minLength={2} maxLength={2} pattern="[A-Za-z]{2}" defaultValue={profile.country ?? ''} /></label>
        <label>Idioma<input name="language" maxLength={12} defaultValue={profile.language} /></label>
        <label>Fuso horário<input name="timezone" maxLength={64} defaultValue={profile.timezone} /></label>
      </div>
      <button className="button">Salvar perfil</button>
    </form>
    <form className="settings-card" onSubmit={saveBoardPreferences}>
      <h3>Tabuleiro</h3>
      <div className="settings-fields">
        <label>Tema
          <select name="theme" defaultValue={settings.boardPreferences.theme}>
            <option value="classic">Clássico</option><option value="wood">Madeira</option><option value="blue">Azul</option>
          </select>
        </label>
        <label>Peças
          <select name="pieceSet" defaultValue={settings.boardPreferences.pieceSet}>
            <option value="unicode">Unicode</option><option value="letters">Letras</option>
          </select>
        </label>
        <label>Velocidade da animação
          <select name="animationSpeedMs" defaultValue={settings.boardPreferences.animationSpeedMs}>
            <option value={100}>Rápida</option><option value={180}>Padrão</option><option value={300}>Suave</option>
          </select>
        </label>
      </div>
      <label className="setting-toggle"><input type="checkbox" name="coordinates" defaultChecked={settings.boardPreferences.coordinates} />Mostrar coordenadas</label>
      <label className="setting-toggle"><input type="checkbox" name="moveEffects" defaultChecked={settings.boardPreferences.moveEffects} />Mostrar efeitos de lance e xeque</label>
      <button className="button" disabled={boardPreferencesBusy}>{boardPreferencesBusy ? 'Salvando…' : 'Salvar preferências do tabuleiro'}</button>
    </form>
    <section className="settings-card">
      <h3>Contas vinculadas</h3>
      {settings.providers.some(({ provider }) => provider === 'GOOGLE')
        ? <><p className="muted">Google está vinculado à sua conta.</p><button className="button ghost" onClick={() => void unlinkGoogle()}>Desvincular Google</button></>
        : <GoogleLoginButton onCredential={linkGoogle} />}
    </section>
    <SettingsToggles
      title="Privacidade"
      endpoint="/profiles/me/privacy"
      value={settings.privacy}
      labels={{
        profilePublic: 'Perfil visível publicamente',
        showCountry: 'Mostrar meu país',
        showStatistics: 'Mostrar estatísticas',
        showGameHistory: 'Permitir visualização do histórico',
        allowFriendRequests: 'Permitir solicitações de amizade',
        allowGameInvitations: 'Permitir convites para partidas',
      }}
      save={save}
      checkbox={checkbox}
    />
    <SettingsToggles
      title="Notificações"
      endpoint="/profiles/me/notifications"
      value={settings.notificationPreferences}
      labels={{
        inApp: 'Notificações no aplicativo',
        email: 'Notificações por email',
        friendRequests: 'Solicitações de amizade',
        gameInvitations: 'Convites para partidas',
        performanceReports: 'Relatórios de desempenho',
        trainingReminders: 'Lembretes de treinamento',
        friendOnline: 'Quando amigos ficarem online',
      }}
      save={save}
      checkbox={checkbox}
    />
  </section>;
}

function SettingsToggles<T extends object>({
  title, endpoint, value, labels, save, checkbox,
}: {
  title: string;
  endpoint: string;
  value: T;
  labels: Partial<Record<keyof T, string>>;
  save: <V extends object>(path: string, next: V, success: string) => Promise<void>;
  checkbox: <V extends object>(key: keyof V, label: string, value: V, update: (next: V) => void) => React.ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <section className="settings-card">
    <h3>{title}</h3>
    <div className="settings-toggles">
      {Object.entries(labels).map(([key, label]) => checkbox(
        key as keyof T,
        label as string,
        draft,
        setDraft,
      ))}
    </div>
    <button className="button" onClick={() => void save(endpoint, draft, `${title} atualizadas.`)}>Salvar {title.toLowerCase()}</button>
  </section>;
}

function PublicProfile() {
  const { username = '' } = useParams();
  const [profile, setProfile] = useState<{
    username: string;
    createdAt: string;
    profile: { displayName: string | null; avatarUrl: string | null; bio: string | null; country: string | null; classicRating: number; rapidRating: number; aiRating: number } | null;
    statistics: { played: number; wins: number; losses: number; draws: number } | null;
    gameHistory: Array<{ id: string; mode: string; result: string | null; updatedAt: string; opponent: string }> | null;
  } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<typeof profile>(`/profiles/${encodeURIComponent(username)}`, {}, false)
      .then(setProfile)
      .catch((reason: Error) => setError(reason.message));
  }, [username]);
  if (error) return <section className="dashboard"><p className="error">{error}</p></section>;
  if (!profile) return <p className="page-loading">Carregando perfil…</p>;
  return <section className="dashboard">
    <header className="dashboard-heading">
      <div><p>Perfil do jogador</p><h2>{profile.profile?.displayName || profile.username}</h2><span>@{profile.username}</span></div>
      {profile.profile?.avatarUrl && <img className="profile-avatar" src={profile.profile.avatarUrl} alt={`Avatar de ${profile.username}`} referrerPolicy="no-referrer" />}
    </header>
    {profile.profile?.bio && <p className="lead">{profile.profile.bio}</p>}
    {profile.profile?.country && <p>País: {profile.profile.country}</p>}
    {profile.profile && <div className="stats">
      <article><span>Clássico</span><strong>{profile.profile.classicRating}</strong></article>
      <article><span>Rápido</span><strong>{profile.profile.rapidRating}</strong></article>
      <article><span>Stockfish</span><strong>{profile.profile.aiRating}</strong></article>
    </div>}
    {profile.statistics && <div className="stats">
      <article><span>Partidas concluídas</span><strong>{profile.statistics.played}</strong></article>
      <article><span>Vitórias</span><strong>{profile.statistics.wins}</strong></article>
      <article><span>Derrotas / empates</span><strong>{profile.statistics.losses} / {profile.statistics.draws}</strong></article>
    </div>}
    {profile.gameHistory && <section className="settings-card">
      <h3>Partidas recentes</h3>
      <div className="social-list">
        {profile.gameHistory.length === 0 && <p className="muted">Nenhuma partida pública concluída.</p>}
        {profile.gameHistory.map((game) => <article key={game.id}>
          <span>{game.mode} · contra {game.opponent}</span><b>{game.result ?? '—'}</b>
        </article>)}
      </div>
    </section>}
  </section>;
}

function PresenceConnection() {
  const { signedIn } = useAuth();
  useEffect(() => {
    const token = signedIn ? getAccessToken() : null;
    if (!token) return;
    const socket = io({ auth: { token } });
    return () => { socket.disconnect(); };
  }, [signedIn]);
  return null;
}

interface SocialFriend {
  id: string;
  username: string;
  online: boolean;
  profile: { displayName: string | null; avatarUrl: string | null; rapidRating: number } | null;
}

interface FriendRequest {
  id: string;
  senderId: string;
  receiverId: string;
  sender: { username: string; profile: { displayName: string | null } | null };
  receiver: { username: string; profile: { displayName: string | null } | null };
}

interface SocialNotification {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

function SocialPage() {
  const [friends, setFriends] = useState<SocialFriend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [notifications, setNotifications] = useState<SocialNotification[]>([]);
  const [invitations, setInvitations] = useState<Array<{
    id: string;
    senderId: string;
    recipientId: string;
    mode: string;
    timeMs: number;
    incrementMs: number;
    expiresAt: string;
    sender: { username: string };
    recipient: { username: string };
  }>>([]);
  const [results, setResults] = useState<Array<{ id: string; username: string; canRequestFriend: boolean; profile: SocialFriend['profile'] }>>([]);
  const [query, setQuery] = useState('');
  const [inviteMode, setInviteMode] = useState<'CLASSIC' | 'RAPID' | 'UNTIMED'>('RAPID');
  const [inviteMinutes, setInviteMinutes] = useState(10);
  const [inviteIncrement, setInviteIncrement] = useState(0);
  const [inviteColor, setInviteColor] = useState<'white' | 'black' | 'random'>('random');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();

  async function loadSocial() {
    try {
      const [friendList, friendRequests, inbox, gameInvitations] = await Promise.all([
        api<SocialFriend[]>('/social/friends'),
        api<FriendRequest[]>('/social/friend-requests'),
        api<SocialNotification[]>('/social/notifications'),
        api<typeof invitations>('/social/game-invitations'),
      ]);
      setFriends(friendList); setRequests(friendRequests); setNotifications(inbox); setInvitations(gameInvitations);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha ao carregar dados sociais'); }
  }
  useEffect(() => {
    void loadSocial();
    const timer = window.setInterval(() => { void loadSocial(); }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  async function search(event: FormEvent) {
    event.preventDefault(); setError(''); setMessage('');
    try {
      const found = await api<typeof results>(`/social/users?q=${encodeURIComponent(query)}`);
      setResults(found);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha na busca'); }
  }
  async function action(path: string, method: 'POST' | 'DELETE' | 'PATCH', success: string) {
    setError(''); setMessage('');
    try {
      await api(path, { method });
      setMessage(success);
      await loadSocial();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'A operação falhou'); }
  }
  async function sendInvitation(friendId: string) {
    setError(''); setMessage('');
    try {
      await api(`/social/game-invitations/${friendId}`, {
        method: 'POST',
        body: JSON.stringify({
          mode: inviteMode,
          timeMs: inviteMode === 'UNTIMED' ? 0 : inviteMinutes * 60000,
          incrementMs: inviteMode === 'UNTIMED' ? 0 : inviteIncrement * 1000,
          senderColor: inviteColor,
        }),
      });
      setMessage('Convite enviado; ele expira em 15 minutos.');
      await loadSocial();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível enviar o convite'); }
  }
  async function acceptInvitation(invitationId: string) {
    setError('');
    try {
      const game = await api<{ id: string }>(`/social/game-invitations/${invitationId}/accept`, { method: 'POST' });
      navigate(`/game/${game.id}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível aceitar o convite'); }
  }

  return <section className="dashboard">
    <header className="dashboard-heading"><div><p>Comunidade</p><h2>Amigos e notificações</h2></div></header>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="success-card" role="status">{message}</p>}
    <section className="settings-card">
      <h3>Encontrar jogadores</h3>
      <form className="social-search" onSubmit={search}>
        <input aria-label="Buscar por nome de usuário" minLength={2} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome de usuário ou nome público" />
        <button className="button">Buscar</button>
      </form>
      <div className="social-list">{results.map((player) => <article key={player.id}>
        <Link to={`/u/${encodeURIComponent(player.username)}`}>@{player.username}</Link>
        <span>{player.profile?.displayName || 'Jogador'} · {player.profile?.rapidRating ?? '—'} rápido</span>
        {player.canRequestFriend && <button className="button small" onClick={() => void action(`/social/friend-requests/${player.id}`, 'POST', 'Solicitação enviada.')}>Adicionar</button>}
      </article>)}</div>
    </section>
    <section className="settings-card">
      <h3>Solicitações de amizade</h3>
      <div className="social-list">
        {requests.length === 0 && <p className="muted">Nenhuma solicitação pendente.</p>}
        {requests.map((request) => {
          const incoming = request.receiverId === getAccessTokenUserId();
          const person = incoming ? request.sender : request.receiver;
          return <article key={request.id}>
            <Link to={`/u/${encodeURIComponent(person.username)}`}>@{person.username}</Link>
            <span>{incoming ? 'Enviou uma solicitação' : 'Aguardando resposta'}</span>
            {incoming
              ? <><button className="button small" onClick={() => void action(`/social/friend-requests/${request.id}/accept`, 'POST', 'Amizade adicionada.')}>Aceitar</button><button className="button ghost small" onClick={() => void action(`/social/friend-requests/${request.id}/decline`, 'POST', 'Solicitação recusada.')}>Recusar</button></>
              : <button className="button ghost small" onClick={() => void action(`/social/friend-requests/${request.id}/cancel`, 'POST', 'Solicitação cancelada.')}>Cancelar</button>}
          </article>;
        })}
      </div>
    </section>
    <section className="settings-card">
      <h3>Configuração dos convites</h3>
      <div className="settings-fields">
        <label>Modalidade<select value={inviteMode} onChange={(event) => setInviteMode(event.target.value as typeof inviteMode)}>
          <option value="RAPID">Rápida</option><option value="CLASSIC">Clássica</option><option value="UNTIMED">Sem relógio</option>
        </select></label>
        {inviteMode !== 'UNTIMED' && <>
          <label>Tempo<select value={inviteMinutes} onChange={(event) => setInviteMinutes(Number(event.target.value))}>
            {[1, 3, 5, 10, 15, 30, 60].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
          </select></label>
          <label>Incremento<select value={inviteIncrement} onChange={(event) => setInviteIncrement(Number(event.target.value))}>
            {[0, 1, 2, 5, 10].map((seconds) => <option key={seconds} value={seconds}>{seconds} s</option>)}
          </select></label>
        </>}
        <label>Suas peças<select value={inviteColor} onChange={(event) => setInviteColor(event.target.value as typeof inviteColor)}>
          <option value="random">Aleatórias</option><option value="white">Brancas</option><option value="black">Pretas</option>
        </select></label>
      </div>
    </section>
    <section className="settings-card">
      <h3>Meus amigos</h3>
      <div className="social-list">
        {friends.length === 0 && <p className="muted">Ainda não há amigos na sua lista.</p>}
        {friends.map((friend) => <article key={friend.id}>
          <Link to={`/u/${encodeURIComponent(friend.username)}`}>@{friend.username}</Link>
          <span>{friend.online ? 'Online' : 'Offline'} · {friend.profile?.rapidRating ?? '—'} rápido</span>
          <button className="button small" onClick={() => void sendInvitation(friend.id)}>Convidar para partida</button>
          <button className="button ghost small" onClick={() => void action(`/social/friends/${friend.id}`, 'DELETE', 'Amizade removida.')}>Remover</button>
        </article>)}
      </div>
    </section>
    <section className="settings-card">
      <h3>Convites de partida</h3>
      <div className="social-list">
        {invitations.length === 0 && <p className="muted">Nenhum convite pendente.</p>}
        {invitations.map((invitation) => {
          const incoming = invitation.recipientId === getAccessTokenUserId();
          const player = incoming ? invitation.sender : invitation.recipient;
          const time = invitation.mode === 'UNTIMED'
            ? 'Sem relógio'
            : `${Math.floor(invitation.timeMs / 60000)}+${invitation.incrementMs / 1000}`;
          return <article key={invitation.id}>
            <span>Partida {invitation.mode} ({time}) com @{player.username}</span>
            {incoming
              ? <><button className="button small" onClick={() => void acceptInvitation(invitation.id)}>Aceitar e jogar</button><button className="button ghost small" onClick={() => void action(`/social/game-invitations/${invitation.id}/decline`, 'POST', 'Convite recusado.')}>Recusar</button></>
              : <button className="button ghost small" onClick={() => void action(`/social/game-invitations/${invitation.id}/cancel`, 'POST', 'Convite cancelado.')}>Cancelar</button>}
          </article>;
        })}
      </div>
    </section>
    <section className="settings-card">
      <h3>Notificações</h3>
      <div className="social-list">
        {notifications.length === 0 && <p className="muted">Nenhuma notificação.</p>}
        {notifications.map((notification) => <article key={notification.id} className={notification.readAt ? '' : 'unread-notification'}>
          <span><b>{notification.title}</b><br />{notification.body}</span>
          {!notification.readAt && <button className="button small" onClick={() => void action(`/social/notifications/${notification.id}/read`, 'PATCH', 'Notificação marcada como lida.')}>Marcar como lida</button>}
        </article>)}
      </div>
      {notifications.some((notification) => !notification.readAt) && <button className="button ghost" onClick={() => void action('/social/notifications/read-all', 'PATCH', 'Notificações marcadas como lidas.')}>Marcar todas como lidas</button>}
    </section>
  </section>;
}

export default function App() {
  const [signedIn, setSignedIn] = useState(Boolean(getAccessToken()));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    restoreSession().then(setSignedIn).finally(() => setReady(true));
  }, []);
  const authValue = useMemo(() => ({ ready, signedIn, setSignedIn }), [ready, signedIn]);
  return <AuthContext.Provider value={authValue}>
    <PresenceConnection />
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Landing />} />
        <Route path="login" element={<AuthPage />} />
        <Route path="register" element={<AuthPage register />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="verify-email" element={<VerifyEmail />} />
        <Route path="resend-verification" element={<ResendVerification />} />
        <Route path="u/:username" element={<PublicProfile />} />
        <Route path="settings" element={<Protected><Settings /></Protected>} />
        <Route path="social" element={<Protected><SocialPage /></Protected>} />
        <Route path="dashboard" element={<Protected><Dashboard /></Protected>} />
        <Route path="play" element={<Protected><Play /></Protected>} />
        <Route path="matchmaking" element={<Protected><OnlineMatchmaking /></Protected>} />
        <Route path="game/:id" element={<Protected><GamePage /></Protected>} />
        <Route path="review/:id" element={<Protected><ReviewPage /></Protected>} />
        <Route path="history" element={<Protected><History /></Protected>} />
        <Route path="training" element={<Protected><Training /></Protected>} />
        <Route path="sessions" element={<Protected><Sessions /></Protected>} />
        <Route path="courses" element={<Protected><Courses /></Protected>} />
        <Route path="courses/:slug" element={<Protected><CourseLesson /></Protected>} />
      </Route>
    </Routes>
  </AuthContext.Provider>;
}
