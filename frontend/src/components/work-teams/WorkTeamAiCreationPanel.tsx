import { Accordion, Button, Group, NumberInput, Stack, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import {
  AiSuggestionAppliedNotice,
  AiSuggestionCard,
} from "../ai/AiSuggestionCard";
import { useWorkTeamTeamRecommendation } from "../../hooks/useOperationRecommendations";
import { ClientSearchAutocomplete } from "../clients/ClientSearchAutocomplete";
import type { TeamRecommendationOption } from "../../types/recommendation";
import type { Service } from "../../types/service";
import { ApiError, getApiErrorMessage } from "../../utils/errors";
import {
  formatAffinityLabel,
  formatRecommendationReasons,
} from "../../utils/recommendation-reasons";
import { WorkTeamServiceSearchAutocomplete } from "./WorkTeamServiceSearchAutocomplete";

/** Tamaño deseado por defecto de la sugerencia (histórico). */
const DEFAULT_TEAM_SIZE = 6;
/** Mínimo que acepta el backend (`WORKFORCE_TEAM_RECOMMENDATION_V1_LIMITS.minTeamSize`). */
const MIN_TEAM_SIZE = 2;
const INSUFFICIENT_ELIGIBLE_EMPLOYEES = "INSUFFICIENT_ELIGIBLE_EMPLOYEES";

function readCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * DIN-604 (Q-36): si el error es 409 INSUFFICIENT_ELIGIBLE_EMPLOYEES y trae `details`
 * (eligibleCount + fixedCount), devuelve cuántos colaboradores pueden formar el equipo.
 * Devuelve null si no es ese error o si no hay details utilizables.
 */
function insufficientTeamCapacity(error: unknown): number | null {
  if (
    !(error instanceof ApiError) ||
    error.status !== 409 ||
    error.code !== INSUFFICIENT_ELIGIBLE_EMPLOYEES ||
    error.details === undefined
  ) {
    return null;
  }
  const eligibleCount = readCount(error.details.eligibleCount);
  const fixedCount = readCount(error.details.fixedCount);
  if (eligibleCount === null || fixedCount === null) {
    return null;
  }
  return eligibleCount + fixedCount;
}

function isInsufficientEligibleError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.code === INSUFFICIENT_ELIGIBLE_EMPLOYEES
  );
}

function idsFingerprint(ids: string[]): string {
  return [...ids].sort((a, b) => a.localeCompare(b)).join("|");
}

function memberNamesSummary(option: TeamRecommendationOption): string {
  const names = option.members.map((m) => m.employee.name);
  if (names.length <= 4) {
    return names.join(" · ");
  }
  const head = names.slice(0, 4).join(" · ");
  return `${head} y ${names.length - 4} más`;
}

function suggestionTitle(lockedCount: number): string {
  if (lockedCount === 0) {
    return "✨ Sugerencia de IA";
  }
  if (lockedCount === 1) {
    return "✨ Para trabajar con el colaborador seleccionado";
  }
  return "✨ Para completar este equipo";
}

export interface WorkTeamAiCreationPanelProps {
  selectedEmployeeIds: string[];
  onApplyMembers: (employeeIds: string[]) => void;
}

/**
 * Proactive work-team AI suggestion card.
 * Auto-fetches when slots remain; selected members are sent as lockedEmployeeIds.
 */
export function WorkTeamAiCreationPanel({
  selectedEmployeeIds,
  onApplyMembers,
}: WorkTeamAiCreationPanelProps) {
  // null = el usuario no eligió tamaño: se usa el default (6), o el default ajustado una sola
  // vez si el backend respondió 409 INSUFFICIENT_ELIGIBLE_EMPLOYEES con details.
  const [teamSizeOverride, setTeamSizeOverride] = useState<number | null>(null);
  // DIN-604 (Q-36): sin GET de conteo de activos. Se pide la sugerencia con 6; si el backend
  // responde 409 con details, se reintenta UNA vez con min(6, max(2, eligibleCount + fixedCount)).
  // Si esa capacidad es < 2, no hay details, o el reintento vuelve a fallar, se muestra el aviso.
  const [capacityAdjustment, setCapacityAdjustment] = useState<
    number | "insufficient" | "user" | null
  >(null);
  const defaultTeamSize =
    typeof capacityAdjustment === "number" ? capacityAdjustment : DEFAULT_TEAM_SIZE;
  const teamSize = teamSizeOverride ?? defaultTeamSize;

  const setTeamSize = (next: number | ((size: number) => number)) => {
    setTeamSizeOverride(typeof next === "function" ? next(teamSize) : next);
    // El usuario elige tamaño: se vuelve a pedir la sugerencia aunque antes se mostró el aviso.
    if (capacityAdjustment === "insufficient") {
      setCapacityAdjustment("user");
    }
  };
  const [clientId, setClientId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [selectedRank, setSelectedRank] = useState(1);
  const [detailOpen, setDetailOpen] = useState(false);
  const [appliedFingerprint, setAppliedFingerprint] = useState<string | null>(null);

  const lockedIds = selectedEmployeeIds;
  const slotsRemain = lockedIds.length < teamSize;
  const currentFingerprint = idsFingerprint(lockedIds);
  const suggestionFullyApplied =
    appliedFingerprint !== null && appliedFingerprint === currentFingerprint && !slotsRemain;
  const teamFilledWithoutSuggestion = !slotsRemain && !suggestionFullyApplied;

  const recommendationQuery = useWorkTeamTeamRecommendation(
    {
      teamSize,
      alternatives: 3,
      lockedEmployeeIds: lockedIds,
      serviceId,
    },
    !suggestionFullyApplied &&
      !teamFilledWithoutSuggestion &&
      slotsRemain &&
      teamSize >= MIN_TEAM_SIZE &&
      capacityAdjustment !== "insufficient",
  );

  const insufficientError =
    recommendationQuery.isError && isInsufficientEligibleError(recommendationQuery.error);
  // Ajuste durante el render (patrón recomendado por React para derivar estado de un resultado):
  // solo cambia capacityAdjustment, que pasa de null a un número o a "insufficient" y nunca vuelve,
  // así que hay como máximo un reintento y no hay bucles.
  if (insufficientError && capacityAdjustment !== "insufficient") {
    if (capacityAdjustment === null && teamSizeOverride === null) {
      const capacity = insufficientTeamCapacity(recommendationQuery.error);
      const adjusted =
        capacity === null
          ? null
          : Math.min(DEFAULT_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, capacity));
      setCapacityAdjustment(
        capacity !== null && capacity >= MIN_TEAM_SIZE && adjusted !== null && adjusted < teamSize
          ? adjusted
          : "insufficient",
      );
    } else {
      setCapacityAdjustment("insufficient");
    }
  }

  const notEnoughActiveEmployees = capacityAdjustment === "insufficient";
  const adjustingTeamSize = insufficientError && !notEnoughActiveEmployees;
  const recommendationLoading = recommendationQuery.isPending || adjustingTeamSize;

  const recommendations = useMemo(
    () => recommendationQuery.data?.recommendations ?? [],
    [recommendationQuery.data?.recommendations],
  );

  const activeOption = useMemo(
    () =>
      recommendations.find((item) => item.rank === selectedRank) ?? recommendations[0] ?? null,
    [recommendations, selectedRank],
  );

  const reasonPreview = activeOption
    ? formatRecommendationReasons(activeOption.reasons).slice(0, 2)
    : [];

  const handleApply = () => {
    if (!activeOption) {
      return;
    }
    const ids = activeOption.members.map((m) => m.employee.id);
    setAppliedFingerprint(idsFingerprint(ids));
    onApplyMembers(ids);
  };

  const handleNextAlternative = () => {
    if (recommendations.length < 2) {
      return;
    }
    const ranks = recommendations.map((r) => r.rank).sort((a, b) => a - b);
    const current = activeOption?.rank ?? ranks[0]!;
    const idx = ranks.indexOf(current);
    const next = ranks[(idx + 1) % ranks.length]!;
    setSelectedRank(next);
    setAppliedFingerprint(null);
  };

  const handleOtherAfterApplied = () => {
    setAppliedFingerprint(null);
    setTeamSize((size) => Math.min(20, Math.max(size + 1, lockedIds.length + 1)));
  };

  const handleClientChange = (nextClientId: string | null) => {
    if (
      nextClientId !== null &&
      selectedService !== null &&
      selectedService.clientId !== nextClientId
    ) {
      setServiceId(null);
      setSelectedService(null);
    }

    setClientId(nextClientId);
  };

  const title = suggestionTitle(lockedIds.length);

  if (suggestionFullyApplied || teamFilledWithoutSuggestion) {
    return (
      <Stack gap="sm">
        {suggestionFullyApplied ? (
          <AiSuggestionAppliedNotice onOtherOption={handleOtherAfterApplied} />
        ) : (
          <Text size="sm" c="dimmed" role="status">
            El equipo ya tiene el tamaño deseado. Aumentalo para pedir otra sugerencia.
          </Text>
        )}
        <NumberInput
          label="Tamaño deseado"
          min={2}
          max={20}
          value={teamSize}
          onChange={(value) => {
            setTeamSize(typeof value === "number" ? value : Number(value) || 2);
            setAppliedFingerprint(null);
          }}
          aria-label="Tamaño deseado del grupo"
        />
      </Stack>
    );
  }

  return (
    <Stack gap="sm">
      <Group grow preventGrowOverflow={false} align="flex-end">
        <NumberInput
          label="Tamaño deseado"
          min={2}
          max={20}
          value={teamSize}
          onChange={(value) => setTeamSize(typeof value === "number" ? value : Number(value) || 2)}
          aria-label="Tamaño deseado del grupo"
        />
        <ClientSearchAutocomplete value={clientId} onChange={handleClientChange} />
        <WorkTeamServiceSearchAutocomplete
          value={serviceId}
          clientId={clientId}
          onChange={setServiceId}
          onServiceSelected={setSelectedService}
        />
      </Group>

      {recommendationLoading && !notEnoughActiveEmployees ? <AiSuggestionCard title={title} loading /> : null}

      {notEnoughActiveEmployees ? (
        <Text size="sm" c="dimmed" role="status">
          No hay suficientes colaboradores activos para sugerir un equipo.
        </Text>
      ) : null}

      {recommendationQuery.isError && !insufficientError ? (
        <AiSuggestionCard
          title={title}
          errorMessage={getApiErrorMessage(recommendationQuery.error)}
          onRetry={() => void recommendationQuery.refetch()}
        />
      ) : null}

      {!recommendationQuery.isPending && !recommendationQuery.isError && activeOption ? (
        <AiSuggestionCard
          title={title}
          scoreLabel={formatAffinityLabel(activeOption.score)}
          actions={
            <>
              <Button size="xs" color="ai" onClick={handleApply}>
                Aplicar sugerencia
              </Button>
              <Button
                size="xs"
                variant="subtle"
                color="ai"
                onClick={() => setDetailOpen((v) => !v)}
              >
                Ver detalle
              </Button>
              {recommendations.length > 1 ? (
                <Button size="xs" variant="light" color="ai" onClick={handleNextAlternative}>
                  Otra opción
                </Button>
              ) : null}
            </>
          }
        >
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {memberNamesSummary(activeOption)}
            </Text>
            {reasonPreview.map((line) => (
              <Text key={line} size="sm" c="dimmed">
                {line}
              </Text>
            ))}
          </Stack>
        </AiSuggestionCard>
      ) : null}

      {detailOpen && activeOption ? (
        <Accordion variant="contained" defaultValue="detail">
          <Accordion.Item value="detail">
            <Accordion.Control>Detalle de la sugerencia</Accordion.Control>
            <Accordion.Panel>
              <Stack gap="xs" component="ul" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {activeOption.members.map((member) => (
                  <Text key={member.employee.id} size="sm" component="li">
                    {member.employee.name}
                    {lockedIds.includes(member.employee.id) ? " (ya seleccionado)" : ""}
                  </Text>
                ))}
              </Stack>
              <Stack gap={4} mt="sm" component="ul">
                {formatRecommendationReasons(activeOption.reasons).map((line) => (
                  <Text key={line} size="sm" component="li">
                    {line}
                  </Text>
                ))}
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      ) : null}
    </Stack>
  );
}
