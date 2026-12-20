/**
 * Auth UI — tela de login/cadastro
 * --------------------------------------------------------------
 * Não acopla com o resto do app. Expõe:
 *   showAuthScreen()  →  mostra a tela
 *   hideAuthScreen()  →  esconde a tela
 *   onAuthenticated(fn) →  callback quando login/cadastro tem sucesso
 *
 * O fluxo segue:
 *   1. Usuário entra → ou clica "criar conta"
 *   2. Submit → chama auth.js
 *   3. Em caso de sucesso (com sessão), dispara o callback registrado
 */
import { signIn, signUp, resetPassword, updatePassword } from '../auth.js';

let onAuthenticatedCb = null;
let onSenhaTrocadaCb = null;
let definirModo = null;   // preenchido por initAuthUI
let mostrarErro = null;

export function showAuthScreen() {
  document.getElementById('auth-screen')?.classList.add('active');
  document.getElementById('app-shell')?.classList.add('hidden');
}

export function hideAuthScreen() {
  document.getElementById('auth-screen')?.classList.remove('active');
  document.getElementById('app-shell')?.classList.remove('hidden');
}

export function onAuthenticated(callback) {
  onAuthenticatedCb = callback;
}

export function onSenhaTrocada(callback) {
  onSenhaTrocadaCb = callback;
}

/** Tela de senha nova: aberta pelo link de "Esqueci a senha", com a sessão do link. */
export function mostrarTelaNovaSenha() {
  definirModo?.('nova-senha');
  showAuthScreen();
}

/** Mensagem de erro na tela de login (ex.: link do e-mail vencido). */
export function mostrarErroNoLogin(mensagem) {
  mostrarErro?.(mensagem);
}

const TEXTOS = {
  signin:       { titulo: 'Entrar', subtitulo: 'Acesse seu diário de trading na nuvem', botao: 'Entrar', carregando: 'Entrando…' },
  signup:       { titulo: 'Criar conta', subtitulo: 'Comece a salvar suas operações na nuvem', botao: 'Cadastrar', carregando: 'Cadastrando…' },
  'nova-senha': { titulo: 'Criar nova senha', subtitulo: 'Escolha a senha que você vai usar para entrar', botao: 'Salvar nova senha', carregando: 'Salvando…' }
};

export function initAuthUI() {
  const form         = document.getElementById('auth-form');
  const emailEl      = document.getElementById('auth-email');
  const passEl       = document.getElementById('auth-password');
  const submitBtn    = document.getElementById('auth-submit');
  const switchBtn    = document.getElementById('auth-switch-mode');
  const forgotBtn    = document.getElementById('auth-forgot');
  const errorBox     = document.getElementById('auth-error');
  const infoBox      = document.getElementById('auth-info');
  const titleEl      = document.getElementById('auth-title');
  const subtitleEl   = document.getElementById('auth-subtitle');
  const confirmEl    = document.getElementById('auth-password-confirm');
  const campoEmail   = document.getElementById('auth-email-field');
  const campoConfirm = document.getElementById('auth-confirm-field');

  let mode = 'signin'; // 'signin' | 'signup' | 'nova-senha'

  function renderMode() {
    const novaSenha = mode === 'nova-senha';
    titleEl.textContent    = TEXTOS[mode].titulo;
    subtitleEl.textContent = TEXTOS[mode].subtitulo;
    submitBtn.textContent  = TEXTOS[mode].botao;
    switchBtn.innerHTML    = mode === 'signup' ? 'Já tem conta? <strong>Entrar</strong>' : 'Não tem conta? <strong>Cadastre-se</strong>';
    switchBtn.style.display = novaSenha ? 'none' : '';
    forgotBtn.style.display = mode === 'signin' ? 'inline' : 'none';
    // Na senha nova o e-mail já é o da sessão do link; o gerenciador de senhas
    // só oferece gerar uma senha forte com autocomplete="new-password"
    campoEmail.style.display   = novaSenha ? 'none' : '';
    emailEl.required           = !novaSenha;
    campoConfirm.style.display = novaSenha ? '' : 'none';
    confirmEl.required         = novaSenha;
    passEl.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
    clearMessages();
  }

  definirModo = (novoModo) => {
    mode = novoModo;
    renderMode();
  };

  function clearMessages() {
    errorBox.textContent = '';
    errorBox.style.display = 'none';
    infoBox.textContent = '';
    infoBox.style.display = 'none';
  }

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.style.display = 'block';
    infoBox.style.display = 'none';
  }

  function showInfo(msg) {
    infoBox.textContent = msg;
    infoBox.style.display = 'block';
    errorBox.style.display = 'none';
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    switchBtn.disabled = loading;
    submitBtn.textContent = loading ? TEXTOS[mode].carregando : TEXTOS[mode].botao;
  }

  mostrarErro = showError;

  switchBtn.addEventListener('click', (e) => {
    e.preventDefault();
    mode = mode === 'signin' ? 'signup' : 'signin';
    renderMode();
  });

  forgotBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    const email = emailEl.value.trim();
    if (!email) { showError('Informe seu e-mail para recuperar a senha.'); return; }
    try {
      await resetPassword(email);
      showInfo('Enviamos um link de recuperação para o seu e-mail.');
    } catch (err) {
      showError(err.message);
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearMessages();

    const email = emailEl.value.trim();
    const password = passEl.value;

    if (mode === 'nova-senha') {
      if (!password || password.length < 6) { showError('A senha deve ter pelo menos 6 caracteres.'); return; }
      if (password !== confirmEl.value) { showError('As duas senhas não são iguais. Digite de novo.'); return; }
      setLoading(true);
      try {
        await updatePassword(password);
        passEl.value = '';
        confirmEl.value = '';
        definirModo('signin');
        onSenhaTrocadaCb?.();
      } catch (err) {
        showError(err.message);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!email || !email.includes('@')) { showError('Informe um e-mail válido.'); return; }
    if (!password || password.length < 6) { showError('A senha deve ter pelo menos 6 caracteres.'); return; }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const { user, session } = await signUp(email, password);
        if (session) {
          // Confirmação de email desabilitada no Supabase → já tem sessão
          onAuthenticatedCb?.(session);
        } else {
          // Email confirmation habilitada → aguarda confirmação
          mode = 'signin';
          renderMode(); // limpa as mensagens: o aviso vem depois
          showInfo('Conta criada! Verifique seu e-mail para confirmar o cadastro e depois faça login.');
        }
      } else {
        const { session } = await signIn(email, password);
        onAuthenticatedCb?.(session);
      }
    } catch (err) {
      showError(err.message);
    } finally {
      setLoading(false);
    }
  });

  renderMode();
}
