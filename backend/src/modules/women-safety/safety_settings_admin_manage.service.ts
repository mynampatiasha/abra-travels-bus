import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import {
  SAFETY_SETTINGS_MODEL,
  type SafetySettings,
  type SafetyTeamMember,
} from './schemas/safety-settings.schema';

export interface UpdateSafetySettingsInput {
  acknowledgeWithinMinutes?: number;
  escalateAfterMinutes?: number;
  policeNumber?: string;
  ambulanceNumber?: string;
  safetyHelpline?: string;
  autoAlertPoliceOnSos?: boolean;
}

export interface AddTeamMemberInput {
  name: string;
  phone: string;
  role: string;
  email?: string;
}

@Injectable()
export class SafetySettingsAdminManageService {
  constructor(
    @InjectModel(SAFETY_SETTINGS_MODEL) private readonly settings: Model<SafetySettings>,
    private readonly auditedChanges: AuditedChangeRunner,
  ) {}

  async getSettings(): Promise<SafetySettings> {
    let doc = await this.settings.findOne({ key: 'global_safety_settings' }).exec();
    if (!doc) {
      doc = await this.settings.create({
        key: 'global_safety_settings',
        acknowledgeWithinMinutes: 2,
        escalateAfterMinutes: 5,
        policeNumber: '112',
        ambulanceNumber: '108',
        safetyHelpline: '1800-200-2272',
        autoAlertPoliceOnSos: false,
        safetyTeam: [
          {
            id: 'mem_1',
            name: 'Abra Safety Ops',
            phone: '9876543210',
            role: 'Lead',
            email: 'safety@abratravels.com',
            active: true,
          },
        ],
      });
    }
    return doc;
  }

  async updateSettings(
    actor: AuthenticatedUserActor,
    input: UpdateSafetySettingsInput,
    client: ClientRequestInfo,
  ): Promise<SafetySettings> {
    const existing = await this.getSettings();

    return this.auditedChanges.run<SafetySettings & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.settings.updated',
      entityType: 'safety_settings',
      before: {
        acknowledgeWithinMinutes: existing.acknowledgeWithinMinutes,
        escalateAfterMinutes: existing.escalateAfterMinutes,
      },
      apply: async () => {
        const doc = await this.settings.findOne({ key: 'global_safety_settings' }).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'Safety settings not found.');
        if (input.acknowledgeWithinMinutes !== undefined) doc.acknowledgeWithinMinutes = input.acknowledgeWithinMinutes;
        if (input.escalateAfterMinutes !== undefined) doc.escalateAfterMinutes = input.escalateAfterMinutes;
        if (input.policeNumber !== undefined) doc.policeNumber = input.policeNumber.trim();
        if (input.ambulanceNumber !== undefined) doc.ambulanceNumber = input.ambulanceNumber.trim();
        if (input.safetyHelpline !== undefined) doc.safetyHelpline = input.safetyHelpline.trim();
        if (input.autoAlertPoliceOnSos !== undefined) doc.autoAlertPoliceOnSos = input.autoAlertPoliceOnSos;
        doc.updatedBy = new Types.ObjectId(actor.userId);
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({
        acknowledgeWithinMinutes: rec.acknowledgeWithinMinutes,
        escalateAfterMinutes: rec.escalateAfterMinutes,
      }),
    });
  }

  async addTeamMember(
    actor: AuthenticatedUserActor,
    input: AddTeamMemberInput,
    client: ClientRequestInfo,
  ): Promise<SafetySettings> {
    await this.getSettings();

    const newMember: SafetyTeamMember = {
      id: `mem_${Date.now()}`,
      name: input.name.trim(),
      phone: input.phone.trim(),
      role: input.role.trim(),
      email: input.email?.trim(),
      active: true,
    };

    return this.auditedChanges.run<SafetySettings & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.team.added',
      entityType: 'safety_settings',
      before: {},
      apply: async () => {
        const doc = await this.settings.findOne({ key: 'global_safety_settings' }).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'Safety settings not found.');
        doc.safetyTeam = doc.safetyTeam ?? [];
        doc.safetyTeam.push(newMember);
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ memberName: newMember.name, role: newMember.role }),
    });
  }

  async removeTeamMember(
    actor: AuthenticatedUserActor,
    memberId: string,
    client: ClientRequestInfo,
  ): Promise<SafetySettings> {
    await this.getSettings();

    return this.auditedChanges.run<SafetySettings & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.team.removed',
      entityType: 'safety_settings',
      before: { memberId },
      apply: async () => {
        const doc = await this.settings.findOne({ key: 'global_safety_settings' }).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'Safety settings not found.');
        doc.safetyTeam = (doc.safetyTeam ?? []).filter((m) => m.id !== memberId);
        await doc.save();
        return doc as any;
      },
      describe: () => ({ memberId }),
    });
  }
}
