import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Checagem otimista: sem cookie de sessão, manda para o login.
// A validação real da sessão e das permissões acontece em cada API (lib/api.ts).
export function proxy(request: NextRequest) {
  const temSessao = request.cookies.has('omni_sessao');
  if (!temSessao) {
    const url = new URL('/login', request.url);
    if (request.nextUrl.pathname !== '/') url.searchParams.set('voltar', request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Páginas do painel. Ficam de fora: APIs, login, arquivos estáticos, PWA e downloads do app.
  matcher: ['/((?!api|login|_next/static|_next/image|favicon.ico|manifest.json|sw.js|offline.html|icons/|downloads/|.*\\.(?:png|svg|ico|jpg|webp|exe|zip)$).*)'],
};
