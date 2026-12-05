import { FormEvent, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';

const API = import.meta.env.DEV ? 'http://localhost:3001/api' : '/api';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main>
      <nav className="nav">
        <Link className="brand" to="/">♞ Chess<span>Trakiio</span></Link>
        <div className="nav-links">
          <Link to="/dashboard">Aprender</Link>
          <Link to="/play">Jogar</Link>
          <Link to="/login" className="button small">Entrar</Link>
        </div>
      </nav>
      {children}
    </main>
  );
}

function Landing() {
  return (
    <Shell>
      <section className="hero">
        <div>
          <p className="eyebrow">Xadrez competitivo e educacional</p>
          <h1>Aprenda. Jogue.<br /><em>Evolua.</em></h1>
          <p className="lead">Treine com análises precisas, enfrente jogadores reais e acompanhe cada avanço no seu rating.</p>
          <div className="actions">
            <Link className="button" to="/register">Começar grátis</Link>
            <Link className="button ghost" to="/play">Jogar agora</Link>
          </div>
        </div>
        <div className="board-preview" aria-label="Tabuleiro de xadrez">
          {Array.from({ length: 64 }, (_, i) => (
            <span key={i} className={(Math.floor(i / 8) + i % 8) % 2 ? 'dark' : 'light'} />
          ))}
        </div>
      </section>
    </Shell>
  );
}

function AuthPage({ register = false }: { register?: boolean }) {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const body = register ? { email, username, password } : { email, password };
    const response = await fetch(`${API}/auth/${register ? 'register' : 'login'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.message ?? 'Não foi possível entrar');
      return;
    }
    localStorage.setItem('accessToken', data.accessToken);
    localStorage.setItem('refreshToken', data.refreshToken);
    navigate('/dashboard');
  }

  return (
    <Shell>
      <section className="auth-card">
        <h2>{register ? 'Criar conta' : 'Bem-vindo de volta'}</h2>
        <form onSubmit={submit}>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          {register && <label>Nome de usuário<input value={username} onChange={(e) => setUsername(e.target.value)} required /></label>}
          <label>Senha<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          {error && <p className="error">{error}</p>}
          <button className="button" type="submit">{register ? 'Criar conta' : 'Entrar'}</button>
        </form>
      </section>
    </Shell>
  );
}

function Dashboard() {
  return (
    <Shell>
      <section className="dashboard">
        <header><p>Bom dia</p><h2>Seu progresso</h2></header>
        <div className="stats">
          <article><span>Rating rápido</span><strong>1200</strong><small>Inicial</small></article>
          <article><span>Precisão</span><strong>—</strong><small>Faça sua primeira análise</small></article>
          <article><span>Treinos</span><strong>0</strong><small>Concluídos</small></article>
        </div>
        <div className="cards">
          <Link to="/play" className="feature-card"><b>Jogar partida</b><span>Encontre um adversário ou jogue contra a IA.</span></Link>
          <Link to="/training" className="feature-card"><b>Treinar táticas</b><span>Resolva exercícios adaptativos com o Stockfish.</span></Link>
        </div>
      </section>
    </Shell>
  );
}

function Play() {
  const [status, setStatus] = useState('Pronto');
  async function create() {
    setStatus('Criando partida…');
    const token = localStorage.getItem('accessToken');
    const response = await fetch(`${API}/games`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'RAPID', timeMs: 600000 }),
    });
    if (!response.ok) {
      setStatus('Faça login para iniciar uma partida');
      return;
    }
    const game = await response.json();
    setStatus(`Partida criada: ${game.id}`);
  }
  return <Shell><section className="play-page"><h2>Encontrar partida</h2><p>{status}</p><button className="button" onClick={create}>Jogar 10 minutos</button></section></Shell>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/register" element={<AuthPage register />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/dashboard" element={<Dashboard />} />
      <Route path="/play" element={<Play />} />
      <Route path="/training" element={<Dashboard />} />
    </Routes>
  );
}
