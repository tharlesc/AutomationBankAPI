import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { IcredTokenService } from './icred.token.service';

/**
 * Client HTTP genérico para a API iCred.
 * Injeta o Bearer Token automaticamente e faz UM retry em caso de 401
 * (token expirado no meio da requisição), forçando renovação.
 */
@Injectable()
export class IcredHttpService {
  private readonly logger = new Logger(IcredHttpService.name);
  private readonly baseUrl: string;

  constructor(
    private readonly tokenService: IcredTokenService,
    private readonly configService: ConfigService,
  ) {
    this.baseUrl = this.configService.get<string>('ICRED_BASE_URL') ?? '';
  }

  async get<T>(path: string, config?: AxiosRequestConfig): Promise<T> {
    return this.request<T>('get', path, undefined, config);
  }

  async post<T>(
    path: string,
    body?: unknown,
    config?: AxiosRequestConfig,
  ): Promise<T> {
    return this.request<T>('post', path, body, config);
  }

  private async request<T>(
    method: 'get' | 'post',
    path: string,
    body?: unknown,
    config?: AxiosRequestConfig,
    isRetry = false,
  ): Promise<T> {
    const token = await this.tokenService.getToken();
    const url = `${this.baseUrl}${path}`;

    try {
      const response: AxiosResponse<T> = await axios.request<T>({
        url,
        method,
        data: body,
        ...config,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(config?.headers ?? {}),
        },
      });

      return response.data;
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;

      if (status === 401 && !isRetry) {
        this.logger.warn(
          `Token expirado/inválido ao chamar ${url}. Renovando e tentando novamente.`,
        );
        await this.tokenService.forceRefresh();
        return this.request<T>(method, path, body, config, true);
      }

      this.logger.error(`Erro ao chamar iCred [${method.toUpperCase()} ${url}]`, error);
      throw error;
    }
  }
}