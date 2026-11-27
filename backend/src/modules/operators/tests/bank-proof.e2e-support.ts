import { type Connection, Types } from 'mongoose';

/**
 * Puts a BANK_PROOF upload into the operator's company KYC file, as the client portal's KYC
 * page does (a stored file and the submission's BANK_PROOF document pointing at it). Only the
 * fields the bank check reads; the file content is not needed.
 */
export async function addBankProof(
  connection: Connection,
  operatorId: string,
  name = 'cancelled-cheque.pdf',
): Promise<string> {
  const operator = new Types.ObjectId(operatorId);
  const fileId = new Types.ObjectId();
  const now = new Date();
  await connection.collection('stored_files').insertOne({
    _id: fileId,
    operatorId: operator,
    originalName: name,
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    storageKey: `${operatorId}/${fileId.toHexString()}.pdf`,
    createdAt: now,
    updatedAt: now,
  });
  await connection.collection('onboarding_submissions').updateOne(
    { operatorId: operator, subjectType: 'OPERATOR' },
    {
      $setOnInsert: { status: 'DRAFT', history: [], submitCount: 0, createdAt: now },
      $push: {
        documents: {
          documentTypeId: new Types.ObjectId(),
          documentTypeKey: 'BANK_PROOF',
          documentTypeName: 'Bank account proof',
          fileIds: [fileId],
          status: 'PENDING',
        },
      } as never,
      $set: { updatedAt: now },
    },
    { upsert: true },
  );
  return fileId.toHexString();
}

/** Takes the operator's BANK_PROOF uploads away again. */
export async function removeBankProofs(connection: Connection, operatorId: string): Promise<void> {
  await connection
    .collection('onboarding_submissions')
    .updateMany({ operatorId: new Types.ObjectId(operatorId) }, {
      $pull: { documents: { documentTypeKey: 'BANK_PROOF' } },
    } as never);
}
