import { Body, Controller, Post, Res } from '@nestjs/common';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { IcredExportService } from './../service/icred.export.service';
import { ExportProposalsFilterDto } from './dto/export-proposals.dto';

@Controller('icred/export')
export class IcredExportController {
  constructor(private readonly icredExportService: IcredExportService) {}

  /**
   * Dispara a exportação em massa de propostas na iCred e retorna o arquivo
   * já pronto para download pelo frontend.
   *
   * POST /icred/export/proposals
   * body: ExportProposalsFilterDto (opcional)
   */
  @Post('proposals')
  async exportProposals(
    @Body() filters: ExportProposalsFilterDto,
    @Res() res: Response,
  ) {
    const filePath = await this.icredExportService.exportProposals(filters);
    const fileName = path.basename(filePath);

    res.download(filePath, fileName, (err) => {
      if (err) {
        console.error('Erro ao enviar arquivo de exportação:', err);
      }
      // Limpeza opcional do arquivo local após o download
      fs.unlink(filePath, () => undefined);
    });
  }
}