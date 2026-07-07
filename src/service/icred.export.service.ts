import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { IcredHttpService } from './icred.http.service';
import {
  ExportProposalsFilterDto,
  IcredExportLayout,
  IcredExportOrigin,
  IcredExportProcessStatus,
} from '../dto/proposal.response.dto';

/**
 * Implementa o fluxo A da documentação iCred: exportação em massa de propostas.
 *
 * Fluxo:
 * 1. GET  /v1/export/origins                     -> encontrar origin "proposals"
 * 2. GET  /v1/export/layouts/{exportOriginUuid}   -> encontrar layout preferido
 * 3. POST /v1/exports/{layoutUuid}                -> inicia exportação, retorna exportProcessUuid
 * 4. POST /v1/export-processes                    -> consulta status do processo (polling)
 * 5. GET  /v1/exports/download/{exportProcessUuid}-> obtém URL final e baixa o arquivo
 */
@Injectable()
export class IcredExportService {
  private readonly logger = new Logger(IcredExportService.name);

  // Pasta de saída - seguindo o mesmo padrão usado nas RPAs (Reports/<Origem>/Input|Output)
  private readonly outputDir = path.resolve(
    'C:/webProjects/LCTech/server/Reports/Icred/Output',
  );

  // Nome da origem que buscamos dentro de /v1/export/origins
  private readonly PROPOSALS_ORIGIN_NAME = 'proposals'; // TODO: confirmar valor exato retornado pela API

  // Nome do layout preferido - "Virtaus" foi o único exemplo citado na doc
  private readonly PREFERRED_LAYOUT_NAME = 'Virtaus'; // TODO: confirmar se é o layout correto para o seu caso

  private readonly POLL_INTERVAL_MS = 5000;
  private readonly POLL_MAX_ATTEMPTS = 24; // 24 * 5s = 2 minutos de espera máxima

  constructor(private readonly icredHttp: IcredHttpService) {
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  /**
   * Executa o fluxo completo de exportação e retorna o caminho do arquivo salvo em disco.
   */
  async exportProposals(
    filters: ExportProposalsFilterDto = {},
  ): Promise<string> {
    this.logger.log('Iniciando exportação de propostas na iCred...');

    const originUuid = await this.getProposalsOriginUuid();
    const layoutUuid = await this.getPreferredLayoutUuid(originUuid);
    const exportProcessUuid = await this.startExport(layoutUuid, filters);

    await this.waitForProcessCompletion(exportProcessUuid);

    const downloadUrl = await this.getDownloadUrl(exportProcessUuid);
    const filePath = await this.downloadFile(downloadUrl, exportProcessUuid);

    this.logger.log(`Exportação concluída. Arquivo salvo em: ${filePath}`);

    return filePath;
  }

  private async getProposalsOriginUuid(): Promise<string> {
    const origins = await this.icredHttp.get<IcredExportOrigin[]>(
      '/partner-management/v1/export/origins',
    );

    const proposalsOrigin = origins.find(
      (origin) =>
        origin.name.toLowerCase() === this.PROPOSALS_ORIGIN_NAME,
    );

    if (!proposalsOrigin) {
      throw new Error(
        `Origem "${this.PROPOSALS_ORIGIN_NAME}" não encontrada em /v1/export/origins. ` +
          `Origens disponíveis: ${origins.map((o) => o.name).join(', ')}`,
      );
    }

    return proposalsOrigin.uuid;
  }

  private async getPreferredLayoutUuid(originUuid: string): Promise<string> {
    const layouts = await this.icredHttp.get<IcredExportLayout[]>(
      `/partner-management/v1/export/layouts/${originUuid}`,
    );

    if (layouts.length === 0) {
      throw new Error(
        `Nenhum layout disponível para a origem ${originUuid}.`,
      );
    }

    const preferredLayout =
      layouts.find(
        (layout) =>
          layout.name.toLowerCase() ===
          this.PREFERRED_LAYOUT_NAME.toLowerCase(),
      ) ?? layouts[0]; // fallback: usa o primeiro layout disponível

    this.logger.log(`Layout selecionado: ${preferredLayout.name}`);

    return preferredLayout.uuid;
  }

  private async startExport(
    layoutUuid: string,
    filters: ExportProposalsFilterDto,
  ): Promise<string> {
    // TODO: validar o formato exato de retorno - assumindo que vem { uuid } ou { exportProcessUuid }
    const response = await this.icredHttp.post<{
      uuid?: string;
      exportProcessUuid?: string;
    }>(`/partner-management/v1/exports/${layoutUuid}`, filters);

    const processUuid = response.exportProcessUuid ?? response.uuid;

    if (!processUuid) {
      throw new Error(
        'Resposta de POST /v1/exports/{layoutUuid} não retornou um identificador de processo. ' +
          'Ajustar o parsing conforme o retorno real da API.',
      );
    }

    this.logger.log(`Processo de exportação iniciado: ${processUuid}`);

    return processUuid;
  }

  private async waitForProcessCompletion(
    exportProcessUuid: string,
  ): Promise<void> {
    for (let attempt = 1; attempt <= this.POLL_MAX_ATTEMPTS; attempt++) {
      // TODO: validar se /v1/export-processes espera o uuid no body, em query param,
      // ou se o status já vem embutido na resposta do passo anterior (startExport).
      const status = await this.icredHttp.post<IcredExportProcessStatus>(
        '/partner-management/v1/export-processes',
        { uuid: exportProcessUuid },
      );

      this.logger.log(
        `[Tentativa ${attempt}/${this.POLL_MAX_ATTEMPTS}] Status do processo: ${status.status}`,
      );

      if (status.status?.toLowerCase() === 'completed') {
        return;
      }

      if (status.status?.toLowerCase() === 'failed') {
        throw new Error(
          `Processo de exportação ${exportProcessUuid} falhou na iCred.`,
        );
      }

      await this.sleep(this.POLL_INTERVAL_MS);
    }

    throw new Error(
      `Tempo limite excedido aguardando conclusão do processo ${exportProcessUuid}.`,
    );
  }

  private async getDownloadUrl(exportProcessUuid: string): Promise<string> {
    const response = await this.icredHttp.get<{ url: string }>(
      `/partner-management/v1/exports/download/${exportProcessUuid}`,
    );

    return response.url;
  }

  private async downloadFile(
    downloadUrl: string,
    exportProcessUuid: string,
  ): Promise<string> {
    // A URL de download é externa e provavelmente já vem assinada/autenticada,
    // por isso usamos axios "puro" aqui, sem passar pelo IcredHttpService
    // (que injeta o Bearer Token da iCred, desnecessário para esse link).
    const response = await axios.get(downloadUrl, {
      responseType: 'arraybuffer',
    });

    // TODO: confirmar extensão real do arquivo (xlsx, csv, pdf?) - assumindo .xlsx por ora
    const fileName = `propostas_export_${exportProcessUuid}.xlsx`;
    const filePath = path.join(this.outputDir, fileName);

    fs.writeFileSync(filePath, response.data);

    return filePath;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}