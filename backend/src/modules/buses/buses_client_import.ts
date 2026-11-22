import {
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { Types } from 'mongoose';
import { memoryStorage } from 'multer';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { normalizePhoneNumber } from '../../common/validation/contact-identifiers';
import {
  ImportQueryDto,
  ImportTemplateQueryDto,
} from '../catalogue-shared/catalogue_import_manage';
import {
  CatalogueImportService,
  IMPORT_MAX_BYTES,
  type ImportColumn,
  type ImportResult,
  type ImportSpec,
  issueMessage,
} from '../catalogue-shared/catalogue_import_manage.service';
import { AMENITY_MODEL } from '../amenities/amenities_admin_manage.service';
import { BUS_TYPE_MODEL } from '../bus-types/schemas/bus-type.schema';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { BusesClientManageService } from './buses_client_manage.service';
import { CreateBusDto } from './dto/bus.dto';

/*
 * Bus import for the operator (client portal, master plan Appendix E.4 Buses "Import"). Like the
 * crew import, a file is taken row by row: every right row is added, every wrong row is listed
 * with the reason and left out. Unlike the crew import, the file is first checked (dry run,
 * nothing saved) and only saved when the operator confirms. Each row is checked with the rules of
 * adding one bus on the screen (the same form rules, an active bus type, a seat arrangement the
 * portal offers, amenities that exist, the usual driver and conductor from the operator's own
 * crew, a registration number no other bus has) and saved by the same BusesClientManageService
 * .create, so it gets the same audit entry and goes for approval like a bus added by hand. The
 * file as a whole is audited as catalogue.imported (entityType my_buses).
 */

/** The seat arrangements the client portal offers (Add bus dialog). */
export const CLIENT_SEAT_LAYOUT_TYPES = [
  '2+2 Seater',
  '2+1 Seater',
  '2+1 Sleeper',
  '1+1 Sleeper',
  '2+1 Semi-sleeper',
] as const;

export const CLIENT_BUS_IMPORT_COLUMNS: readonly ImportColumn[] = [
  { key: 'registration', header: 'Registration', required: true, aliases: ['Registration number'], sample: 'TS09 UB 1234' },
  { key: 'bus_name', header: 'Bus Name', required: true, aliases: ['Name'], sample: 'Kaveri Gold 12' },
  { key: 'bus_type', header: 'Bus Type', required: true, aliases: ['Type'], sample: 'AC Sleeper' },
  { key: 'seats', header: 'Seats', required: true, aliases: ['Seat capacity'], sample: '40' },
  { key: 'layout', header: 'Layout', aliases: ['Seat arrangement', 'Seat layout'], sample: '2+1 Sleeper' },
  { key: 'amenities', header: 'Amenities', sample: 'WIFI; CHARGING_POINT' },
  { key: 'make', header: 'Make', sample: 'Volvo' },
  { key: 'insurance_expiry', header: 'Insurance Expiry', aliases: ['Insurance valid till'], sample: '2027-03-31' },
  { key: 'default_driver', header: 'Default Driver', aliases: ['Driver'], sample: '' },
  { key: 'default_conductor', header: 'Default Conductor', aliases: ['Conductor'], sample: '' },
  { key: 'operator_id', header: 'Operator ID', sample: '' },
];

const FIELD_HEADERS: Readonly<Record<string, string>> = {
  registrationNumber: 'Registration',
  name: 'Bus Name',
  busTypeId: 'Bus Type',
  seatCapacity: 'Seats',
  seatLayoutType: 'Layout',
  amenities: 'Amenities',
  make: 'Make',
  insuranceExpiryDate: 'Insurance Expiry',
  defaultDriverId: 'Default Driver',
  defaultConductorId: 'Default Conductor',
};

interface NamedRow {
  _id: Types.ObjectId;
  name: string;
}
interface AmenityRow extends NamedRow {
  key: string;
}
interface CrewRow extends NamedRow {
  phone: string;
  role: string;
  status: string;
}

/** The import of one operator's buses. The operator comes from the signed-in user only. */
export function clientBusImportSpec(
  operatorId: Types.ObjectId,
): ImportSpec<CreateBusDto, BusesClientManageService> {
  return {
    key: 'my_buses',
    columns: CLIENT_BUS_IMPORT_COLUMNS,
    async begin(context) {
      const types = await context.connection
        .model<NamedRow & { isActive: boolean }>(BUS_TYPE_MODEL)
        .find({ isActive: true })
        .lean<NamedRow[]>()
        .exec();
      const amenities = await context.connection
        .model<AmenityRow & { isActive: boolean }>(AMENITY_MODEL)
        .find({ isActive: true })
        .lean<AmenityRow[]>()
        .exec();
      const crew = await context.connection
        .collection<CrewRow>('operator_crew')
        .find({ operatorId, isDeleted: { $ne: true } })
        .toArray();
      context.state.busTypes = types;
      context.state.amenities = amenities;
      context.state.crew = crew;
      context.state.seen = new Map<string, number>();
    },
    async prepare(raw, context, rowNumber) {
      const label = raw.registration || `Row ${rowNumber}`;
      const errors: string[] = [];

      // Own operator only: a file that names another company is refused row by row
      if (raw.operator_id && raw.operator_id.toLowerCase() !== operatorId.toHexString()) {
        errors.push('Operator ID: you can only add buses to your own company.');
      }

      const busTypes = context.state.busTypes as NamedRow[];
      const typeText = raw.bus_type ?? '';
      const busType = busTypes.find(
        (type) =>
          type._id.toHexString() === typeText.toLowerCase() ||
          type.name.trim().toLowerCase() === typeText.trim().toLowerCase(),
      );
      if (!typeText) errors.push('Bus Type: is required.');
      else if (!busType) errors.push(`Bus Type: "${typeText}" is not an active bus type.`);

      let layout: string | undefined;
      if (raw.layout) {
        layout = CLIENT_SEAT_LAYOUT_TYPES.find(
          (candidate) => candidate.toLowerCase() === raw.layout!.trim().toLowerCase(),
        );
        if (!layout) {
          errors.push(`Layout: "${raw.layout}" is not a seat arrangement. Use one of: ${CLIENT_SEAT_LAYOUT_TYPES.join(', ')}.`);
        }
      }

      const amenityRows = context.state.amenities as AmenityRow[];
      const amenityKeys: string[] = [];
      for (const part of (raw.amenities ?? '').split(/[;,|]/)) {
        const wanted = part.trim();
        if (!wanted) continue;
        const found = amenityRows.find(
          (amenity) =>
            amenity.key.toLowerCase() === wanted.toLowerCase() ||
            amenity.name.trim().toLowerCase() === wanted.toLowerCase(),
        );
        if (!found) errors.push(`Amenities: "${wanted}" is not an amenity Abra offers.`);
        else if (!amenityKeys.includes(found.key)) amenityKeys.push(found.key);
      }

      const crewRows = context.state.crew as CrewRow[];
      const crewOf = (text: string | undefined, role: 'DRIVER' | 'CONDUCTOR', header: string): string | undefined => {
        const value = (text ?? '').trim();
        if (!value) return undefined;
        const roleName = role === 'DRIVER' ? 'driver' : 'conductor';
        const phone = normalizePhoneNumber(value);
        const person = crewRows.find(
          (row) =>
            row._id.toHexString() === value.toLowerCase() ||
            (phone !== undefined && (normalizePhoneNumber(row.phone) ?? row.phone) === phone),
        );
        if (!person) {
          errors.push(`${header}: choose a ${roleName} from your crew list (their phone number).`);
          return undefined;
        }
        if (person.role !== role) {
          errors.push(`${header}: ${person.name} is not a ${roleName}.`);
          return undefined;
        }
        if (person.status !== 'ACTIVE') {
          errors.push(`${header}: ${person.name} is not active.`);
          return undefined;
        }
        return person._id.toHexString();
      };
      const defaultDriverId = crewOf(raw.default_driver, 'DRIVER', 'Default Driver');
      const defaultConductorId = crewOf(raw.default_conductor, 'CONDUCTOR', 'Default Conductor');

      const seats = raw.seats ? Number(raw.seats) : undefined;
      const candidate: Record<string, unknown> = {
        registrationNumber: raw.registration ?? '',
        name: raw.bus_name ?? '',
        // An unknown or empty bus type was explained above; a stand-in id keeps the form check quiet
        busTypeId: (busType?._id ?? new Types.ObjectId()).toHexString(),
        seatCapacity: seats,
        amenities: amenityKeys,
        ...(layout ? { seatLayoutType: layout } : {}),
        ...(raw.make ? { make: raw.make } : {}),
        ...(raw.insurance_expiry ? { insuranceExpiryDate: raw.insurance_expiry } : {}),
        ...(defaultDriverId ? { defaultDriverId } : {}),
        ...(defaultConductorId ? { defaultConductorId } : {}),
      };
      if (raw.seats && !Number.isFinite(seats)) {
        errors.push(`Seats: "${raw.seats}" is not a number.`);
        delete candidate.seatCapacity;
      }
      // The same form rules as adding one bus (POST /client/buses)
      const parsed = CreateBusDto.zodSchema.safeParse(candidate);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? '');
          const message = `${FIELD_HEADERS[field] ?? field}: ${issueMessage(issue)}`;
          if (!errors.includes(message)) errors.push(message);
        }
      }
      if (errors.length > 0 || !parsed.success) return { errors, label };

      const registration = parsed.data.registrationNumber;
      const seen = context.state.seen as Map<string, number>;
      const earlier = seen.get(registration);
      if (earlier !== undefined) {
        return { errors: [`Registration ${registration} is already in row ${earlier} of this file.`], label };
      }
      seen.set(registration, rowNumber);
      // buses.registrationNumber is unique over every bus (any operator, removed ones too)
      const taken = await context.connection
        .collection('buses')
        .countDocuments({ registrationNumber: registration });
      if (taken > 0) {
        return { errors: [`A bus with registration ${registration} already exists.`], label };
      }
      return { dto: parsed.data, label };
    },
    async create(context, actor, dto, client) {
      await context.service.create(actor, dto, client);
    },
  };
}

function operatorOf(actor: AuthenticatedUserActor): Types.ObjectId {
  if (!actor.operatorId || !Types.ObjectId.isValid(actor.operatorId)) {
    throw new ApiException('PERMISSION_DENIED', 'Caller must belong to an operator.');
  }
  return new Types.ObjectId(actor.operatorId);
}

@ApiTags('client portal')
@Controller('client/buses')
export class BusesClientImportController {
  constructor(
    private readonly importer: CatalogueImportService,
    private readonly service: BusesClientManageService,
  ) {}

  @Get('import/template')
  @RequirePermission('buses.create')
  @ApiOperation({
    summary: 'Template to import my buses',
    description:
      'Requires buses.create. The column headings and one example row, as csv (default) or xlsx ' +
      '(`format`). Bus Type, Layout and Amenities take the names shown in the portal; Default ' +
      'Driver and Default Conductor take the phone number of a person in your crew list.',
  })
  async template(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: ImportTemplateQueryDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.importer.template(clientBusImportSpec(operatorOf(actor)), query.format);
    response.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.body, { type: file.contentType });
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermission('buses.create')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: IMPORT_MAX_BYTES, files: 1, fields: 2 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Import my buses from a file',
    description:
      'Requires buses.create. A csv or xlsx file (field `file`, at most 1 MB and 500 rows). ' +
      '`dryRun=true` (default) only checks and lists every row with its errors; `dryRun=false` ' +
      'adds the rows that are right (each goes for approval, as a bus added by hand) and lists ' +
      'the others with the reason. Every added bus and the import are audited.',
  })
  run(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: ImportQueryDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Req() request: Request,
  ): Promise<ImportResult> {
    return this.importer.run(
      clientBusImportSpec(operatorOf(actor)),
      this.service,
      actor,
      clientRequestInfo(request),
      file?.buffer,
      query.dryRun,
    );
  }
}
