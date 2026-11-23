import { randomUUID } from 'node:crypto';
import { type ClientSession, type Connection, type Types } from 'mongoose';
import {
  BUS_DOC_TYPES,
  type BusDocFile,
  type BusDocType,
  DEFAULT_REMIND_DAYS,
} from '../../buses/bus_documents_client_manage.service';
import { type StoredSubmission } from '../repositories/submission.repository';

/** The bus paper a KYC document type stands for (BUS_RC is the RC), or null when it is not one. */
export function busDocTypeOfKycKey(key: string): BusDocType | null {
  const type = key.replace(/^BUS_/, '') as BusDocType;
  return (BUS_DOC_TYPES as readonly string[]).includes(type) && type !== 'OTHER' ? type : null;
}

interface StoredFileRow {
  _id: Types.ObjectId;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  createdAt?: Date;
}

/**
 * When Abra approves a bus's KYC, its approved, dated papers (RC, permit, insurance, fitness,
 * pollution) become the bus's documents, so the operator uploads them once: the Bus documents page,
 * the trip checks and the driver's pre-trip check all read them. A paper the bus already has with
 * the same or a later expiry date is left as it is. The files are shared, not copied.
 */
export async function copyApprovedBusPapers(
  connection: Connection,
  submission: StoredSubmission,
  session: ClientSession,
  now: Date,
): Promise<number> {
  if (submission.subjectType !== 'BUS' || !submission.busId) return 0;
  const busId = submission.busId;
  const papers = submission.documents.filter(
    (document) =>
      document.status === 'APPROVED' &&
      document.expiryDate &&
      busDocTypeOfKycKey(document.documentTypeKey) !== null,
  );
  if (papers.length === 0) return 0;

  const existing = await connection
    .collection<{ docType: BusDocType; validTill: Date }>('bus_documents')
    .find({ busId, isDeleted: { $ne: true } } as object, { session })
    .toArray();
  const fileIds = papers.flatMap((paper) => paper.fileIds);
  const files = await connection
    .collection<StoredFileRow>('stored_files')
    .find({ _id: { $in: fileIds } } as object, { session })
    .toArray();
  const fileById = new Map(files.map((file) => [file._id.toHexString(), file]));

  let added = 0;
  for (const paper of papers) {
    const docType = busDocTypeOfKycKey(paper.documentTypeKey) as BusDocType;
    const validTill = paper.expiryDate as Date;
    const covered = existing.some(
      (doc) => doc.docType === docType && new Date(doc.validTill).getTime() >= validTill.getTime(),
    );
    if (covered) continue;
    const busFiles: BusDocFile[] = paper.fileIds
      .map((id) => fileById.get(id.toHexString()))
      .filter((file): file is StoredFileRow => file !== undefined)
      .map((file) => ({
        fileId: randomUUID(),
        storageKey: file.storageKey,
        originalName: file.originalName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        uploadedAt: file.createdAt ?? now,
      }));
    await connection.collection('bus_documents').insertOne(
      {
        operatorId: submission.operatorId,
        busId,
        docType,
        docName: paper.documentTypeName,
        validTill,
        remindDaysBefore: [...DEFAULT_REMIND_DAYS],
        files: busFiles,
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
      },
      { session },
    );
    added++;
  }
  return added;
}
