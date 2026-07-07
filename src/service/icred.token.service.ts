import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

interface IcredTokenResponse {
  access_token: string;
  scope: string;
  token_type: string;
  expires_in: number; // segundos, normalmente 299
}

/**
 * Gerencia o token OAuth2 da iCred.
 * O token expira em ~5 minutos (expires_in), então cacheamos em memória
 * e renovamos automaticamente antes do vencimento (margem de segurança de 10s).
 */
@Injectable()
export class IcredTokenService {
  private readonly logger = new Logger(IcredTokenService.name);

  private cachedToken: string | null = null;
  private expiresAt = 0; // timestamp (ms) de quando o token deixa de ser válido

  constructor(private readonly configService: ConfigService) {}

  async getToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.expiresAt) {
      return this.cachedToken;
    }

    return this.requestNewToken();
  }

  /** Força a renovação do token, ignorando o cache. Útil em retries após 401. */
  async forceRefresh(): Promise<string> {
    return this.requestNewToken();
  }

  private async requestNewToken(): Promise<string> {
    const baseUrl = this.configService.get<string>('ICRED_BASE_URL');
    const clientId = this.configService.get<string>('ICRED_CLIENT_ID');
    const clientSecret = this.configService.get<string>('ICRED_CLIENT_SECRET');

    try {
      const response = await axios.post<IcredTokenResponse>(
        `${baseUrl}/authorization-server/oauth2/token`,
        new URLSearchParams({
          grant_type: 'client_credentials', // TODO: validar - iCred pode usar outro grant_type
          client_id: clientId ?? '',
          client_secret: clientSecret ?? '',
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );

      const { access_token, expires_in } = response.data;

      this.cachedToken = access_token;
      // margem de segurança de 10s para evitar usar um token expirado por causa de latência
      this.expiresAt = Date.now() + (expires_in - 10) * 1000;

      this.logger.log(
        `Novo token iCred obtido. Expira em ${expires_in}s.`,
      );

      return access_token;
    } catch (error) {
      this.logger.error('Falha ao obter token da iCred', error);
      throw new Error('Não foi possível autenticar na API iCred.');
    }
  }
}