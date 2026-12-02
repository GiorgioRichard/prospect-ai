import busboy from "busboy";
import type { Request } from "express";
import { HttpError } from "./http-error.js";

export interface UploadedForm {
  readonly fields: Record<string, string>;
  readonly file: { readonly name: string; readonly bytes: Uint8Array } | null;
}

/** Lê multipart/form-data com um único arquivo e limites rígidos (tamanho, campos, partes). */
export function readMultipart(req: Request, maxFileBytes: number): Promise<UploadedForm> {
  if (!req.is("multipart/form-data")) {
    return Promise.reject(new HttpError("INVALID_INPUT", "Envie o arquivo como multipart/form-data"));
  }
  return new Promise((resolve, reject) => {
    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        limits: { files: 1, fileSize: maxFileBytes, fields: 10, fieldSize: 4000, parts: 12 },
      });
    } catch {
      reject(new HttpError("INVALID_INPUT", "Formulário inválido"));
      return;
    }

    const fields: Record<string, string> = {};
    let file: UploadedForm["file"] = null;
    let failure: HttpError | null = null;
    const fail = (error: HttpError) => {
      failure ??= error;
    };

    parser.on("field", (name, value, info) => {
      if (info.valueTruncated) fail(new HttpError("INVALID_INPUT", `Campo ${name} grande demais`));
      else fields[name] = value;
    });
    parser.on("file", (_name, stream, info) => {
      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("limit", () =>
        fail(new HttpError("INVALID_INPUT", `O arquivo passa de ${Math.round(maxFileBytes / (1024 * 1024))} MB.`)),
      );
      stream.on("close", () => {
        file = { name: (info.filename || "arquivo.csv").slice(0, 200), bytes: new Uint8Array(Buffer.concat(chunks)) };
      });
    });
    parser.on("filesLimit", () => fail(new HttpError("INVALID_INPUT", "Envie apenas um arquivo")));
    parser.on("partsLimit", () => fail(new HttpError("INVALID_INPUT", "Formulário com partes demais")));
    parser.on("error", () => fail(new HttpError("INVALID_INPUT", "Formulário inválido")));
    parser.on("close", () => (failure ? reject(failure) : resolve({ fields, file })));
    req.pipe(parser);
  });
}
