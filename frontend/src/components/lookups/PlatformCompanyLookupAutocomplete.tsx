import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getPlatformCompanyLookups } from "../../api/platform-companies.api";
import { useAsyncSearchOptions } from "../../hooks/useAsyncSearchOptions";
import { useAuth } from "../../hooks/useAuth";
import { DEFAULT_LOOKUP_LIMIT, LOOKUP_STALE_TIME_MS } from "../../queryKeys/lookups";
import type { PlatformCompanyLookup } from "../../types/platform-company-lookup";
import type { SearchAutocompleteOption } from "../../types/search-autocomplete";
import { SearchAutocomplete } from "../common/SearchAutocomplete";

const lookupKeyBase = ["platform-company-lookups"] as const;

function mapPlatformCompanyToOption(company: PlatformCompanyLookup): SearchAutocompleteOption {
  return {
    id: company.id,
    label: company.name,
    description: company.status === "ACTIVE" ? "Activa" : String(company.status),
  };
}

interface PlatformCompanyLookupAutocompleteProps {
  value: string | null;
  onChange: (value: string | null) => void;
  label?: string;
  error?: boolean;
  helperText?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
}

export function PlatformCompanyLookupAutocomplete({
  value,
  onChange,
  label = "Empresa",
  error = false,
  helperText,
  disabled = false,
  required = false,
  placeholder = "Nombre de la empresa",
}: PlatformCompanyLookupAutocompleteProps) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  const fetchCompanies = useCallback(
    async (search: string, signal: AbortSignal) =>
      getPlatformCompanyLookups(
        {
          search: search || undefined,
          limit: DEFAULT_LOOKUP_LIMIT,
        },
        { signal },
      ),
    [],
  );

  const {
    inputValue,
    setInputValue,
    options,
    isLoading,
    hasSearched,
  } = useAsyncSearchOptions<PlatformCompanyLookup>({
    getQueryKey: (debouncedSearch) => [...lookupKeyBase, debouncedSearch] as const,
    fetchItems: fetchCompanies,
    mapToOption: mapPlatformCompanyToOption,
    scopeKey: "platform",
    enabled: isPlatformAdmin,
    staleTime: LOOKUP_STALE_TIME_MS,
    minSearchLength: 0,
  });

  const listedOption = options.find((option) => option.id === value);
  const { data: selectedOptions } = useQuery({
    queryKey: [...lookupKeyBase, "selected", value] as const,
    queryFn: ({ signal }) => getPlatformCompanyLookups({ id: value! }, { signal }).then((items) =>
      items.map(mapPlatformCompanyToOption),
    ),
    enabled: Boolean(value) && isPlatformAdmin && !listedOption,
    staleTime: LOOKUP_STALE_TIME_MS,
  });

  const selectedOption = listedOption ?? selectedOptions?.[0] ?? null;

  return (
    <SearchAutocomplete
      label={label}
      value={value}
      onChange={(id) => {
        const option = options.find((item) => item.id === id);
        if (option) {
          queryClient.setQueryData([...lookupKeyBase, "selected", id], [option]);
        }
        onChange(id);
      }}
      options={options}
      inputValue={inputValue}
      onInputChange={setInputValue}
      selectedOption={selectedOption}
      loading={isLoading}
      hasSearched={hasSearched}
      error={error}
      helperText={helperText}
      disabled={disabled || !isPlatformAdmin}
      required={required}
      placeholder={placeholder}
      noOptionsText="Sin empresas coincidentes"
      loadingText="Buscando empresas..."
    />
  );
}