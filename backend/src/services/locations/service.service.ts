import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { clientRepository } from "../../repositories/client.repository";
import { serviceRepository } from "../../repositories/locations/service.repository";
import type {
  CreateServiceInput,
  ListServicesQuery,
  UpdateServiceInput,
} from "../../schemas/service.schema";
import { normalizeOptionalText } from "../../utils/normalize-optional-text";
import { buildPaginationMeta } from "../../utils/pagination";
import { isOperationalLocationNameDuplicateKeyError } from "../../utils/operations/service-name-duplicate-errors";
import { companyLocationTypesService } from "../companies/company-location-types.service";
import { locationZoneService } from "./location-zone.service";
import { commercialOperationalAccessService } from "../billing/commercial-operational-access.service";
import { commercialTrialLimitsService } from "../billing/commercial-trial-limits.service";

const SERVICE_NAME_ALREADY_EXISTS_MESSAGE =
  "Ya existe un servicio con este nombre en la compañía.";

const throwIfDuplicateName = (error: unknown): never => {
  if (isOperationalLocationNameDuplicateKeyError(error)) {
    throw new AppError(
      409,
      "SERVICE_NAME_ALREADY_EXISTS",
      SERVICE_NAME_ALREADY_EXISTS_MESSAGE,
    );
  }

  throw error;
};

const validateClientForService = async (
  companyId: string,
  clientId: string | null | undefined,
): Promise<void> => {
  if (clientId === undefined || clientId === null) {
    return;
  }

  const client = await clientRepository.findById(companyId, clientId);

  if (!client) {
    throw new AppError(
      404,
      "CLIENT_NOT_FOUND",
      "Cliente no encontrado",
    );
  }

  if (!client.isActive) {
    throw new AppError(
      409,
      "CLIENT_INACTIVE",
      "No se puede asignar el servicio a un cliente inactivo",
    );
  }
};

function normalizeServiceTextFields<
  T extends {
    address?: string | null;
    neighborhood?: string | null;
    locality?: string | null;
    serviceFormat?: string | null;
  },
>(input: T): T {
  const next = { ...input };

  if ("address" in input) {
    next.address = normalizeOptionalText(
      input.address,
    ) as T["address"];
  }

  if ("neighborhood" in input) {
    next.neighborhood = normalizeOptionalText(
      input.neighborhood,
    ) as T["neighborhood"];
  }

  if ("locality" in input) {
    next.locality = normalizeOptionalText(
      input.locality,
    ) as T["locality"];
  }

  if ("serviceFormat" in input) {
    next.serviceFormat = normalizeOptionalText(
      input.serviceFormat,
    ) as T["serviceFormat"];
  }

  return next;
}

export const serviceService = {
  async create(
    companyId: string,
    input: CreateServiceInput,
  ) {
    await commercialOperationalAccessService.assertCanCreateLocation(companyId);

    const normalized = normalizeServiceTextFields(input);

    await validateClientForService(
      companyId,
      normalized.clientId,
    );

    await companyLocationTypesService.assertActiveServiceFormat(
      companyId,
      normalized.serviceFormat,
      normalized.clientId,
    );

    const name = input.name.trim();

    const existing =
      await serviceRepository.findByCompanyAndName(
        companyId,
        name,
      );

    if (existing) {
      throw new AppError(
        409,
        "SERVICE_NAME_ALREADY_EXISTS",
        SERVICE_NAME_ALREADY_EXISTS_MESSAGE,
      );
    }

    const zone =
      await locationZoneService.findOrCreateByNameLocality(
        companyId,
        normalized.neighborhood ?? "",
        normalized.locality ?? null,
      );

    const writePayload = {
      ...normalized,
      name,
      neighborhood: zone?.name ?? normalized.neighborhood ?? null,
      locality: zone?.locality ?? normalized.locality ?? null,
      locationZoneId: zone?.id ?? null,
    };

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      await commercialTrialLimitsService.assertCanCreateOperationalLocationInTransaction(
        transaction,
        companyId,
      );
      const created = await serviceRepository.createInTransaction(
        transaction,
        companyId,
        writePayload,
      );
      await transaction.commit();
      return created;
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // preserve root
      }
      throwIfDuplicateName(error);
      throw error;
    }
  },

  async list(
    companyId: string,
    query: ListServicesQuery,
  ) {
    const result = await serviceRepository.list(
      companyId,
      query,
    );

    return {
      data: result.items,
      meta: buildPaginationMeta(
        query.page,
        query.limit,
        result.total,
      ),
    };
  },

  /**
   * Company-global geo facets (not filtered by other list query params).
   * Includes active and inactive locations; see repository contract.
   */
  async listFacets(companyId: string) {
    return serviceRepository.listGeoFacets(companyId);
  },

  async getById(
    companyId: string,
    id: string,
  ) {
    const service = await serviceRepository.findById(
      companyId,
      id,
    );

    if (!service) {
      throw new AppError(
        404,
        "SERVICE_NOT_FOUND",
        "Servicio no encontrado",
      );
    }

    return service;
  },

  async update(
    companyId: string,
    id: string,
    input: UpdateServiceInput,
  ) {
    const existing = await this.getById(
      companyId,
      id,
    );

    const normalized =
      normalizeServiceTextFields(input);

    await validateClientForService(
      companyId,
      normalized.clientId,
    );

    const effectiveClientId = normalized.clientId !== undefined ? normalized.clientId : existing.clientId;
    const effectiveServiceFormat = normalized.serviceFormat !== undefined ? normalized.serviceFormat : existing.serviceFormat;
    const serviceFormatChanged = normalized.serviceFormat !== undefined && normalized.serviceFormat !== existing.serviceFormat;
    if (normalized.serviceFormat !== undefined || normalized.clientId !== undefined) {
      await companyLocationTypesService.assertActiveServiceFormat(
        companyId,
        effectiveServiceFormat,
        effectiveClientId,
        !serviceFormatChanged,
      );
    }

    if (normalized.active === false) {
      const hasSchedules =
        await serviceRepository.hasActiveOrScheduledOperations(
          companyId,
          id,
        );

      if (hasSchedules) {
        throw new AppError(
          409,
          "SERVICE_HAS_ACTIVE_OR_SCHEDULED_OPERATIONS",
          "No se puede desactivar un servicio con operaciones activas o programadas",
        );
      }
    }

    const neighborhood =
      normalized.neighborhood !== undefined
        ? normalized.neighborhood
        : existing.neighborhood;

    const locality =
      normalized.locality !== undefined
        ? normalized.locality
        : existing.locality;

    const geoTouched =
      normalized.neighborhood !== undefined ||
      normalized.locality !== undefined;

    let locationZoneId: string | null | undefined =
      undefined;

    let syncedNeighborhood:
      | string
      | null
      | undefined = undefined;

    let syncedLocality:
      | string
      | null
      | undefined = undefined;

    if (geoTouched) {
      const zone =
        await locationZoneService.findOrCreateByNameLocality(
          companyId,
          neighborhood ?? "",
          locality ?? null,
        );

      locationZoneId = zone?.id ?? null;
      syncedNeighborhood =
        zone?.name ?? neighborhood ?? null;
      syncedLocality =
        zone?.locality ?? locality ?? null;
    }

    const updatePayload = {
      ...normalized,
      name:
        input.name !== undefined
          ? input.name.trim()
          : undefined,
      ...(geoTouched
        ? {
            neighborhood: syncedNeighborhood,
            locality: syncedLocality,
            locationZoneId,
          }
        : {}),
    };

    if (updatePayload.name !== undefined) {
      const duplicate =
        await serviceRepository.findByCompanyAndNameExcludingId(
          companyId,
          updatePayload.name,
          id,
        );

      if (duplicate) {
        throw new AppError(
          409,
          "SERVICE_NAME_ALREADY_EXISTS",
          SERVICE_NAME_ALREADY_EXISTS_MESSAGE,
        );
      }
    }

    const reactivating = normalized.active === true && existing.active === false;

    try {
      if (reactivating) {
        const pool = getPool();
        const transaction = new sql.Transaction(pool);
        await transaction.begin();
        try {
          await commercialTrialLimitsService.assertCanCreateOperationalLocationInTransaction(
            transaction,
            companyId,
          );
          const updated = await serviceRepository.updateInTransaction(
            transaction,
            companyId,
            id,
            updatePayload,
          );
          if (!updated) {
            throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
          }
          await transaction.commit();
          return updated;
        } catch (error) {
          try {
            await transaction.rollback();
          } catch {
            // preserve root
          }
          throwIfDuplicateName(error);
          throw error;
        }
      }

      const updated =
        await serviceRepository.update(
          companyId,
          id,
          updatePayload,
        );

      if (!updated) {
        throw new AppError(
          404,
          "SERVICE_NOT_FOUND",
          "Servicio no encontrado",
        );
      }

      return updated;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      throwIfDuplicateName(error);
    }
  },

  async deactivate(
    companyId: string,
    id: string,
  ) {
    await this.getById(companyId, id);

    const hasSchedules =
      await serviceRepository.hasActiveOrScheduledOperations(
        companyId,
        id,
      );

    if (hasSchedules) {
      throw new AppError(
        409,
        "SERVICE_HAS_ACTIVE_OR_SCHEDULED_OPERATIONS",
        "No se puede desactivar un servicio con operaciones activas o programadas",
      );
    }

    const updated =
      await serviceRepository.deactivate(
        companyId,
        id,
      );

    if (!updated) {
      throw new AppError(
        404,
        "SERVICE_NOT_FOUND",
        "Servicio no encontrado",
      );
    }

    return updated;
  },
};
