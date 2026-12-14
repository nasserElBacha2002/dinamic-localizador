export interface Client {
  id: string;
  companyId: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
}

/** GET /clients paginated list rows (audit fields omitted on the wire). */
export type ClientListItem = Pick<Client, "id" | "companyId" | "name" | "isActive">;

export interface ClientFilters {
  active?: boolean;
  search?: string;
  sortBy?: "name" | "updatedAt";
  sortDirection?: "asc" | "desc";
  page?: number;
  limit?: number;
}
