import type { Request, Response } from "express";
import type {
  ListLocationZonesQuery,
  SearchLocationZonesQuery,
} from "../schemas/location-zone.schema";
import { locationZoneService } from "../services/locations/location-zone.service";
import { requireRequestCompanyId } from "../utils/request-company";
import { toLocationZoneOptionItem } from "./lean-list-dto/list-projections";

export const locationZoneController = {
  async list(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const query = (req.validatedQuery ?? { includeInactive: false }) as ListLocationZonesQuery;
    const zones = await locationZoneService.list(companyId, query);
    if (query.view === "options") {
      res.status(200).json({ data: zones.map(toLocationZoneOptionItem) });
      return;
    }
    res.status(200).json({ data: zones });
  },

  async search(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const zones = await locationZoneService.search(
      companyId,
      (req.validatedQuery ?? { q: "" }) as SearchLocationZonesQuery,
    );
    res.status(200).json({ data: zones });
  },

  async geocodingSummary(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const summary = await locationZoneService.geocodingSummary(companyId);
    res.status(200).json({ data: summary });
  },

  async create(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const zone = await locationZoneService.create(companyId, req.companyRole!, req.body);
    res.status(201).json({ data: zone });
  },

  async update(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const zone = await locationZoneService.update(
      companyId,
      req.companyRole!,
      String(req.params.zoneId),
      req.body,
      { isPlatformAdmin: Boolean(req.isPlatformAdmin) },
    );
    res.status(200).json({ data: zone });
  },

  async geocode(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const force = Boolean(req.body?.force);
    const zone = await locationZoneService.geocode(
      companyId,
      req.companyRole!,
      String(req.params.zoneId),
      { force, isPlatformAdmin: Boolean(req.isPlatformAdmin) },
    );
    res.status(200).json({ data: zone });
  },
};
