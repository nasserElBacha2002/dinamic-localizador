import {
  Alert,
  Button,
  Card,
  Grid,
  Group,
  Stack,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMemo, useReducer, useRef, useState, type ChangeEvent } from "react";
import { Link as RouterLink, useNavigate, useParams } from "react-router";
import { ErrorState, LoadingState, PageHeader, PaginationControls } from "../../../design-system";
import { useAuth } from "../../../hooks/useAuth";
import {
  useMarketingBlogActionLogs,
  useMarketingBlogArticle,
  useMarketingBlogCapabilities,
  useMarketingBlogMutations,
  useMarketingBlogRevisions,
} from "../../../hooks/useMarketingBlog";
import type { MarketingBlogContentInput } from "../../../types/marketing-blog";
import { getMarketingBlogRevision } from "../../../api/marketing-blog.api";
import { getApiErrorCode, getApiErrorMessage } from "../../../utils/errors";
import { formatDateTime } from "../../../utils/dates";
import { renderSanitizedMarkdownPreview } from "../../../utils/sanitize-markdown-preview";
import {
  actionLogResultLabel,
  blockReasonIfDirty,
  canApproveAndPublish,
  canArchiveArticle,
  canRequestEditorialChanges,
  canSaveDraft,
  canShowPublisherActions,
  canStartDraftFromPublished,
  canSubmitToReview,
  canUnpublishArticle,
  formatMarketingBlogInspectableToken,
  isStaleRevisionError,
  marketingBlogWorkflowStatusLabel,
} from "./marketing-blog-ui";
import {
  MARKETING_BLOG_RELOAD_CONFIRM_MESSAGE,
  blockReasonForInspectedEditorial,
  buildApproveMutationInput,
  buildUpdateDraftMutationInput,
  canPersistDirtyDraft,
  canReloadOrChangeRevisionInspect,
  deriveFormStateFromArticleDetail,
  emptyMarketingBlogEditorSession,
  isMarketingBlogFormFieldsDisabled,
  isViewingHistoricalInspect,
  livePendingMatchesInspected,
  reduceMarketingBlogEditorSession,
  resolveDisplayedContent,
  resolveHistoricalInspectSnapshot,
  resolveInspectedSnapshot,
  resolveLocalEditDirty,
  shouldMarkRemoteConflictWhileDirty,
  canRunInspectedEditorialAction,
} from "./marketing-blog-editor-form";
import { MarketingBlogEditorErrorBoundary } from "./MarketingBlogEditorErrorBoundary";
import { marketingBlogPublicSeoTitleDescription } from "./marketing-blog-editor-seo";

const HISTORY_PAGE_SIZE = 10;
const REVISIONS_PAGE_SIZE = 8;

function readTextFieldValue(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): string {
  return event.currentTarget.value;
}

function readOptionalTextFieldValue(
  event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
): string | null {
  const value = readTextFieldValue(event);
  return value.length > 0 ? value : null;
}

export function MarketingBlogArticleEditorPage() {
  const { articleId } = useParams<{ articleId: string }>();
  const isNew = articleId === "new";
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const detail = useMarketingBlogArticle(isNew ? undefined : articleId, isPlatformAdmin);
  const hasLoadedArticle = Boolean(detail.data);

  if (!isPlatformAdmin) {
    return <ErrorState message="Solo un superadministrador de plataforma puede gestionar el blog." />;
  }

  if (!isNew && detail.isLoading && !hasLoadedArticle) {
    return <LoadingState message="Cargando artículo..." />;
  }

  if (!isNew && detail.isError && !hasLoadedArticle) {
    return <ErrorState message={getApiErrorMessage(detail.error)} />;
  }

  return (
    <MarketingBlogEditorErrorBoundary key={articleId ?? "new"}>
      <MarketingBlogArticleEditorWorkspace
        key={articleId ?? "new"}
        articleId={articleId}
        isNew={isNew}
        detail={detail}
        isPlatformAdmin={isPlatformAdmin}
        refetchFailed={!isNew && detail.isError && hasLoadedArticle}
        refetchErrorMessage={detail.isError ? getApiErrorMessage(detail.error) : undefined}
      />
    </MarketingBlogEditorErrorBoundary>
  );
}

type WorkspaceProps = {
  articleId: string | undefined;
  isNew: boolean;
  detail: ReturnType<typeof useMarketingBlogArticle>;
  isPlatformAdmin: boolean;
  refetchFailed?: boolean;
  refetchErrorMessage?: string;
};

function MarketingBlogArticleEditorWorkspace({
  articleId,
  isNew,
  detail,
  isPlatformAdmin,
  refetchFailed = false,
  refetchErrorMessage,
}: WorkspaceProps) {
  const navigate = useNavigate();
  const caps = useMarketingBlogCapabilities(isPlatformAdmin);
  const [logsOffset, setLogsOffset] = useState(0);
  const [inspectionId, setInspectionId] = useState<string | null>(null);
  const [revisionsOffset, setRevisionsOffset] = useState(0);
  const logs = useMarketingBlogActionLogs(
    isNew ? undefined : articleId,
    { limit: HISTORY_PAGE_SIZE, offset: logsOffset },
    isPlatformAdmin,
  );
  const revisions = useMarketingBlogRevisions(
    isNew ? undefined : articleId,
    { limit: REVISIONS_PAGE_SIZE, offset: revisionsOffset },
    isPlatformAdmin,
  );
  const mutations = useMarketingBlogMutations();

  const [slug, setSlug] = useState("");
  const [changesNote, setChangesNote] = useState("");
  const articleLoadGenerationRef = useRef(0);
  const localEditEpochRef = useRef(0);

  const pendingRevision = detail.data?.pendingRevision ?? null;
  const publishedRevision = detail.data?.publishedRevision ?? null;
  const article = detail.data?.article;

  const serverForm = useMemo(
    () => (detail.data ? deriveFormStateFromArticleDetail(detail.data) : null),
    [detail.data],
  );

  const isMutationPending =
    mutations.createDraft.isPending ||
    mutations.uploadMedia.isPending ||
    mutations.updateDraft.isPending ||
    mutations.startDraft.isPending ||
    mutations.submitReview.isPending ||
    mutations.requestChanges.isPending ||
    mutations.approve.isPending ||
    mutations.unpublish.isPending ||
    mutations.archive.isPending;

  const sessionContext = useMemo(
    () => ({
      serverForm,
      pendingRevision,
      isMutationPending,
    }),
    [serverForm, pendingRevision, isMutationPending],
  );

  const [session, dispatchSession] = useReducer(
    (state, action: Parameters<typeof reduceMarketingBlogEditorSession>[1]) =>
      reduceMarketingBlogEditorSession(state, action, sessionContext),
    emptyMarketingBlogEditorSession(),
  );

  const content = resolveDisplayedContent(session, serverForm);
  const metaTitleDescription = marketingBlogPublicSeoTitleDescription(content);
  const isDirty = resolveLocalEditDirty(session);
  const inspectedSnapshot = resolveInspectedSnapshot(session, serverForm);
  const historicalInspectSnapshot = resolveHistoricalInspectSnapshot(session);
  const viewingHistorical = isViewingHistoricalInspect(session);

  const computedRemoteConflict = shouldMarkRemoteConflictWhileDirty(
    pendingRevision,
    session.frozenDraftBase,
    isDirty,
  );
  const remoteConflict = session.forceRemoteConflict || computedRemoteConflict;

  const isPublisher = Boolean(caps.data?.isPublisher);
  const inspectedMatchesLive = livePendingMatchesInspected(pendingRevision, inspectedSnapshot);
  const inspectedWorkflowStatus = inspectedSnapshot?.workflowStatus ?? null;

  const patchContent = (updater: (prev: MarketingBlogContentInput) => MarketingBlogContentInput) => {
    localEditEpochRef.current += 1;
    dispatchSession({ type: "patch_content", updater });
  };

  const reloadFromServer = async () => {
    if (!canReloadOrChangeRevisionInspect({ isMutationPending })) {
      return;
    }
    if (isDirty) {
      const confirmed = window.confirm(MARKETING_BLOG_RELOAD_CONFIRM_MESSAGE);
      if (!confirmed) {
        return;
      }
    }
    const generation = articleLoadGenerationRef.current;
    const editEpochAtStart = localEditEpochRef.current;
    const result = await detail.refetch();
    if (generation !== articleLoadGenerationRef.current) {
      return;
    }
    if (localEditEpochRef.current !== editEpochAtStart) {
      return;
    }
    if (result.isError || !result.data) {
      dispatchSession({ type: "reload_failure" });
      notifications.show({
        color: "red",
        message: getApiErrorMessage(result.error) ?? "No se pudo recargar la revisión.",
      });
      return;
    }
    dispatchSession({ type: "reload_success" });
  };

  const inspectRevision = async (revisionId: string) => {
    if (!articleId) return;
    if (isDirty && !window.confirm(
      "Se descartarán los cambios locales sin guardar para inspeccionar esta revisión. ¿Continuar?",
    )) return;

    const editEpochAtStart = localEditEpochRef.current;
    setInspectionId(revisionId);
    try {
      const revision = [pendingRevision, publishedRevision].find((item) => item?.id === revisionId)
        ?? await getMarketingBlogRevision(articleId, revisionId);
      if (localEditEpochRef.current === editEpochAtStart) {
        dispatchSession({ type: "select_historical", revision, discardLocalEdits: true });
      }
    } catch (error) {
      notifications.show({ color: "red", message: getApiErrorMessage(error) });
    } finally {
      setInspectionId(null);
    }
  };

  const previewHtml = renderSanitizedMarkdownPreview(content.bodyMarkdown);

  const notifyEditorialBlock = () => {
    const reason =
      blockReasonForInspectedEditorial({
        remoteConflict,
        isDirty,
        inspected: inspectedSnapshot,
        livePending: pendingRevision,
      }) ?? blockReasonIfDirty(isDirty);
    notifications.show({
      color: "orange",
      message: reason ?? "No se puede ejecutar la acción.",
    });
  };

  const saveContent = async () => {
    if (isMutationPending) {
      return;
    }
    if (isNew) {
      try {
        const created = await mutations.createDraft.mutateAsync({ slug: slug.trim(), content });
        notifications.show({ color: "green", message: "Borrador creado." });
        navigate(`/platform/marketing/blog/articles/${created.article.id}`, { replace: true });
      } catch (error) {
        notifications.show({ color: "red", message: getApiErrorMessage(error) });
      }
      return;
    }
    if (
      !article ||
      !session.frozenDraftBase ||
      !canPersistDirtyDraft({
        remoteConflict,
        frozen: session.frozenDraftBase,
        isDirty,
        viewingHistorical,
      })
    ) {
      if (remoteConflict) {
        notifications.show({
          color: "orange",
          message: "Hay conflicto de revisión. Recargá antes de guardar.",
        });
      }
      return;
    }
    try {
      const liveContent = resolveDisplayedContent(session, serverForm);
      await mutations.updateDraft.mutateAsync(
        buildUpdateDraftMutationInput({
          articleId: article.id,
          content: liveContent,
          frozen: session.frozenDraftBase,
        }),
      );
      dispatchSession({ type: "save_success" });
      await detail.refetch();
      notifications.show({ color: "green", message: "Borrador actualizado." });
    } catch (error) {
      const code = getApiErrorCode(error);
      if (isStaleRevisionError(code)) {
        dispatchSession({ type: "reload_failure" });
      }
      notifications.show({ color: "red", message: getApiErrorMessage(error) });
    }
  };

  const runInspectAction = async (runner: () => Promise<void>) => {
    if (isMutationPending) {
      return;
    }
    if (
      !canRunInspectedEditorialAction({
        remoteConflict,
        isDirty,
        inspected: inspectedSnapshot,
        livePending: pendingRevision,
      })
    ) {
      notifyEditorialBlock();
      return;
    }
    try {
      await runner();
    } catch (error) {
      const code = getApiErrorCode(error);
      if (isStaleRevisionError(code)) {
        dispatchSession({ type: "reload_failure" });
      }
      notifications.show({ color: "red", message: getApiErrorMessage(error) });
    }
  };

  const startDraftFromPublished = async () => {
    if (isMutationPending || !article) {
      return;
    }
    const base = publishedRevision
      ? deriveFormStateFromArticleDetail({
          article,
          pendingRevision: null,
          publishedRevision,
        }).content
      : content;
    try {
      await mutations.startDraft.mutateAsync({ articleId: article.id, content: base });
      notifications.show({ color: "green", message: "Nuevo borrador iniciado." });
    } catch (error) {
      notifications.show({ color: "red", message: getApiErrorMessage(error) });
    }
  };

  const saveEnabled = canSaveDraft({
    isNew,
    pendingRevision,
    isMutationPending,
    article,
    remoteConflict,
    viewingHistorical,
  });
  const formFieldsDisabled =
    viewingHistorical ||
    isMarketingBlogFormFieldsDisabled({
      isNew,
      isMutationPending,
      draftEditable: saveEnabled,
    });
  const editorialBase = {
    isDirty,
    isMutationPending,
    remoteConflict,
    inspectedMatchesLive,
    article,
    inspectedWorkflowStatus,
  };
  const submitEnabled = canSubmitToReview(editorialBase);
  const changesEnabled = canRequestEditorialChanges(editorialBase);
  const approveEnabled = canApproveAndPublish({ ...editorialBase, isPublisher });
  const newDraftEnabled = canStartDraftFromPublished({
    article,
    pendingRevision,
    publishedRevision,
    isMutationPending,
    remoteConflict,
    isDirty,
  });

  const saveButtonLoading = isNew ? mutations.createDraft.isPending : mutations.updateDraft.isPending;

  return (
    <Stack gap="md">
      <PageHeader
        title={isNew ? "Nuevo artículo" : `Artículo: ${article?.slug ?? ""}`}
        description="Edite el borrador pendiente sin alterar el contenido publicado hasta aprobar."
        action={
          <Button component={RouterLink} to="/platform/marketing/blog" variant="default">
            Volver al listado
          </Button>
        }
      />
      {refetchFailed ? (
        <Alert color="red" title="No se pudo actualizar desde el servidor">
          <Stack gap="xs">
            <Text size="sm">
              {refetchErrorMessage ?? "El borrador local se conservó."} Reintentá la recarga cuando quieras.
            </Text>
            <Button size="xs" variant="light" onClick={() => void reloadFromServer()}>
              Reintentar recarga
            </Button>
          </Stack>
        </Alert>
      ) : null}
      {remoteConflict ? (
        <Alert color="orange" title="Conflicto de revisión">
          <Stack gap="xs">
            <Text size="sm">
              La revisión cambió en el servidor. Recargá para alinear el formulario antes de guardar.
            </Text>
            <Button size="xs" variant="light" onClick={() => void reloadFromServer()}>
              Recargar revisión
            </Button>
          </Stack>
        </Alert>
      ) : null}
      {viewingHistorical && session.historicalRevision ? (
        <Alert color="blue" title="Revisión histórica (solo lectura)">
          <Stack gap="xs">
            <Text size="sm">
              Inspeccionando v{session.historicalRevision.revisionNumber} ·{" "}
              {marketingBlogWorkflowStatusLabel(session.historicalRevision.workflowStatus)} · ID{" "}
              {formatMarketingBlogInspectableToken(session.historicalRevision.id)}
              {historicalInspectSnapshot
                ? ` · SHA ${formatMarketingBlogInspectableToken(historicalInspectSnapshot.contentSha256)}`
                : ""}
            </Text>
            <Button
              size="xs"
              variant="light"
              disabled={!canReloadOrChangeRevisionInspect({ isMutationPending })}
              onClick={() => dispatchSession({ type: "clear_historical" })}
            >
              Volver al borrador vigente
            </Button>
          </Stack>
        </Alert>
      ) : null}
      {isDirty ? (
        <Alert color="yellow">Tenés cambios locales sin guardar.</Alert>
      ) : null}
      {!inspectedMatchesLive && inspectedSnapshot && pendingRevision && !remoteConflict && !isDirty ? (
        <Alert color="orange" title="Revisión desalineada">
          <Text size="sm">
            La revisión vigente cambió. Recargá el artículo antes de acciones editoriales.
          </Text>
        </Alert>
      ) : null}
      <Grid>
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Card withBorder p="md">
            <Stack gap="sm">
              {isNew ? (
                <TextInput
                  label="Slug"
                  description="Solo minúsculas, números y guiones."
                  value={slug}
                  onChange={(event) => setSlug(readTextFieldValue(event))}
                  required
                  disabled={formFieldsDisabled}
                />
              ) : (
                <Text size="sm" c="dimmed">
                  Slug: <strong>{article?.slug}</strong>
                </Text>
              )}
              <TextInput
                label="Título"
                value={content.title ?? ""}
                onChange={(event) => {
                  const title = readTextFieldValue(event);
                  patchContent((prev) => ({ ...prev, title }));
                }}
                required
                disabled={formFieldsDisabled}
              />
              <Textarea
                label="Resumen"
                value={content.summary ?? ""}
                onChange={(event) => {
                  const summary = readOptionalTextFieldValue(event);
                  patchContent((prev) => ({ ...prev, summary }));
                }}
                disabled={formFieldsDisabled}
              />
              <Tabs defaultValue="edit">
                <Tabs.List>
                  <Tabs.Tab value="edit">Markdown</Tabs.Tab>
                  <Tabs.Tab value="preview">Vista previa</Tabs.Tab>
                </Tabs.List>
                <Tabs.Panel value="edit" pt="sm">
                  <Textarea
                    label="Cuerpo"
                    minRows={14}
                    value={content.bodyMarkdown ?? ""}
                    onChange={(event) => {
                      const bodyMarkdown = readTextFieldValue(event);
                      patchContent((prev) => ({ ...prev, bodyMarkdown }));
                    }}
                    required
                    disabled={formFieldsDisabled}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="preview" pt="sm">
                  <div
                    className="marketing-blog-markdown-preview"
                    // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- HTML from renderSanitizedMarkdownPreview (shared markdown sanitizer).
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                </Tabs.Panel>
              </Tabs>
              <TextInput
                label="Clave de imagen (GCS)"
                description="Usá la carga o pegá una clave ya subida para este artículo."
                value={content.heroImageObjectKey ?? ""}
                onChange={(event) => {
                  const heroImageObjectKey = readOptionalTextFieldValue(event);
                  patchContent((prev) => ({ ...prev, heroImageObjectKey }));
                }}
                disabled={formFieldsDisabled}
              />
              {!isNew && article ? (
                <Group>
                  <Button
                    variant="light"
                    component="label"
                    disabled={formFieldsDisabled || mutations.uploadMedia.isPending}
                    loading={mutations.uploadMedia.isPending}
                  >
                    Subir imagen portada
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        if (!file || formFieldsDisabled) {
                          return;
                        }
                        const mime = file.type as "image/jpeg" | "image/png" | "image/webp";
                        if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
                          notifications.show({
                            color: "red",
                            message: "Solo JPEG, PNG o WebP.",
                          });
                          return;
                        }
                        if (file.size > 5 * 1024 * 1024) {
                          notifications.show({
                            color: "red",
                            message: "La imagen no puede superar 5 MB.",
                          });
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          const result = typeof reader.result === "string" ? reader.result : "";
                          const dataBase64 = result.split(",")[1] ?? "";
                          void mutations.uploadMedia
                            .mutateAsync({
                              articleId: article.id,
                              contentType: mime,
                              dataBase64,
                            })
                            .then(({ objectKey }) => {
                              patchContent((prev) => ({ ...prev, heroImageObjectKey: objectKey }));
                              notifications.show({ color: "green", message: "Imagen subida." });
                            })
                            .catch((error) =>
                              notifications.show({
                                color: "red",
                                message: getApiErrorMessage(error),
                              }),
                            );
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </Button>
                </Group>
              ) : null}
              <TextInput
                label="Texto alternativo de imagen"
                value={content.heroImageAlt ?? ""}
                onChange={(event) => {
                  const heroImageAlt = readOptionalTextFieldValue(event);
                  patchContent((prev) => ({ ...prev, heroImageAlt }));
                }}
                disabled={formFieldsDisabled}
              />
              <TextInput
                label="Meta título"
                description={metaTitleDescription}
                value={content.metaTitle ?? ""}
                onChange={(event) => {
                  const metaTitle = readOptionalTextFieldValue(event);
                  patchContent((prev) => ({ ...prev, metaTitle }));
                }}
                disabled={formFieldsDisabled}
              />
              <Textarea
                label="Meta descripción"
                value={content.metaDescription ?? ""}
                onChange={(event) => {
                  const metaDescription = readOptionalTextFieldValue(event);
                  patchContent((prev) => ({ ...prev, metaDescription }));
                }}
                disabled={formFieldsDisabled}
              />
              <Group>
                <Button
                  onClick={() => void saveContent()}
                  loading={saveButtonLoading}
                  disabled={!saveEnabled}
                >
                  {isNew ? "Crear borrador" : "Guardar borrador"}
                </Button>
                {newDraftEnabled ? (
                  <Button variant="light" onClick={() => void startDraftFromPublished()}>
                    Nuevo borrador sobre publicado
                  </Button>
                ) : null}
              </Group>
            </Stack>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack gap="md">
            {!isNew && inspectedSnapshot && !viewingHistorical ? (
              <Card withBorder p="md">
                <Title order={4}>Revisión inspeccionada</Title>
                <Text size="sm">
                  Estado: {marketingBlogWorkflowStatusLabel(inspectedSnapshot.workflowStatus)} · ID{" "}
                  {formatMarketingBlogInspectableToken(inspectedSnapshot.revisionId)} · SHA{" "}
                  {formatMarketingBlogInspectableToken(inspectedSnapshot.contentSha256)}
                </Text>
                <Group mt="sm">
                  <Button
                    variant="default"
                    disabled={!submitEnabled}
                    onClick={() =>
                      void runInspectAction(async () => {
                        await mutations.submitReview.mutateAsync({
                          articleId: article!.id,
                          revisionId: inspectedSnapshot.revisionId,
                          expectedContentSha256: inspectedSnapshot.contentSha256,
                        });
                        notifications.show({ color: "green", message: "Enviado a revisión." });
                      })
                    }
                  >
                    Enviar a revisión
                  </Button>
                  <Button
                    variant="default"
                    disabled={!changesEnabled}
                    onClick={() =>
                      void runInspectAction(async () => {
                        await mutations.requestChanges.mutateAsync({
                          articleId: article!.id,
                          revisionId: inspectedSnapshot.revisionId,
                          expectedContentSha256: inspectedSnapshot.contentSha256,
                          note: changesNote.trim() || "Solicitar ajustes.",
                        });
                        notifications.show({ color: "yellow", message: "Cambios solicitados." });
                      })
                    }
                  >
                    Solicitar cambios
                  </Button>
                  {canShowPublisherActions(isPublisher) ? (
                    <Button
                      color="green"
                      disabled={!approveEnabled}
                      onClick={() => {
                        if (
                          !canRunInspectedEditorialAction({
                            remoteConflict,
                            isDirty,
                            inspected: inspectedSnapshot,
                            livePending: pendingRevision,
                          })
                        ) {
                          notifyEditorialBlock();
                          return;
                        }
                        const ok = window.confirm(
                          `¿Publicar la revisión ${formatMarketingBlogInspectableToken(inspectedSnapshot.revisionId, 36)} con hash ${formatMarketingBlogInspectableToken(inspectedSnapshot.contentSha256, 64)}?`,
                        );
                        if (!ok) {
                          return;
                        }
                        void runInspectAction(async () => {
                          await mutations.approve.mutateAsync(
                            buildApproveMutationInput({
                              articleId: article!.id,
                              inspected: inspectedSnapshot,
                            }),
                          );
                          notifications.show({ color: "green", message: "Artículo publicado." });
                        });
                      }}
                    >
                      Aprobar / Publicar
                    </Button>
                  ) : null}
                </Group>
                <Textarea
                  mt="sm"
                  label="Nota de cambios solicitados"
                  value={changesNote}
                  onChange={(event) => setChangesNote(readTextFieldValue(event))}
                  disabled={isMutationPending}
                />
              </Card>
            ) : null}
            {!isNew && publishedRevision ? (
              <Card withBorder p="md">
                <Title order={4}>Revisión publicada (solo lectura)</Title>
                <Text size="sm">v{publishedRevision.revisionNumber}</Text>
                <Text size="sm" mt="xs">
                  {publishedRevision.title}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={4}>
                  {publishedRevision.bodyMarkdown}
                </Text>
              </Card>
            ) : null}
            {!isNew && article ? (
              <Card withBorder p="md">
                <Group justify="space-between">
                  <Title order={4}>Acciones</Title>
                  {canShowPublisherActions(isPublisher) ? (
                    <Group>
                      <Button
                        variant="light"
                        color="orange"
                        disabled={!canUnpublishArticle({ isPublisher, article, isMutationPending })}
                        onClick={() => {
                          if (!window.confirm("¿Despublicar este artículo?")) {
                            return;
                          }
                          if (isMutationPending) {
                            return;
                          }
                          void mutations.unpublish
                            .mutateAsync(article.id)
                            .then(() => notifications.show({ color: "green", message: "Despublicado." }))
                            .catch((error) =>
                              notifications.show({ color: "red", message: getApiErrorMessage(error) }),
                            );
                        }}
                      >
                        Despublicar
                      </Button>
                      <Button
                        variant="light"
                        color="red"
                        disabled={!canArchiveArticle({ isPublisher, article, isMutationPending })}
                        onClick={() => {
                          if (!window.confirm("¿Archivar este artículo?")) {
                            return;
                          }
                          if (isMutationPending) {
                            return;
                          }
                          void mutations.archive
                            .mutateAsync(article.id)
                            .then(() => notifications.show({ color: "green", message: "Archivado." }))
                            .catch((error) =>
                              notifications.show({ color: "red", message: getApiErrorMessage(error) }),
                            );
                        }}
                      >
                        Archivar
                      </Button>
                    </Group>
                  ) : null}
                </Group>
              </Card>
            ) : null}
            {!isNew && revisions.data ? (
              <Card withBorder p="md">
                <Title order={4}>Revisiones anteriores</Title>
                <Stack gap={4} mt="sm">
                  {revisions.data.items.length === 0 ? (
                    <Text size="sm" c="dimmed">
                      Sin revisiones históricas.
                    </Text>
                  ) : (
                    revisions.data.items.map((rev) => (
                      <Group key={rev.id} justify="space-between" wrap="nowrap">
                        <Text size="xs">
                          v{rev.revisionNumber} · {marketingBlogWorkflowStatusLabel(rev.workflowStatus)} ·{" "}
                          {formatDateTime(rev.updatedAt)}
                        </Text>
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          disabled={Boolean(inspectionId) || !canReloadOrChangeRevisionInspect({ isMutationPending })}
                          loading={inspectionId === rev.id}
                          onClick={() => void inspectRevision(rev.id)}
                        >
                          Inspeccionar
                        </Button>
                      </Group>
                    ))
                  )}
                </Stack>
                <PaginationControls
                  meta={{
                    page: Math.floor(revisionsOffset / REVISIONS_PAGE_SIZE) + 1,
                    pageSize: REVISIONS_PAGE_SIZE,
                    totalItems: revisions.data.total,
                    totalPages: Math.max(1, Math.ceil(revisions.data.total / REVISIONS_PAGE_SIZE)),
                  }}
                  onPageChange={(page) => setRevisionsOffset((page - 1) * REVISIONS_PAGE_SIZE)}
                />
              </Card>
            ) : null}
            {!isNew && logs.data ? (
              <Card withBorder p="md">
                <Title order={4}>Historial de acciones</Title>
                <Stack gap={4} mt="sm">
                  {logs.data.items.length === 0 ? (
                    <Text size="sm" c="dimmed">
                      Sin registros.
                    </Text>
                  ) : (
                    logs.data.items.map((entry) => (
                      <Text key={entry.id} size="xs">
                        {formatDateTime(entry.createdAt)} · {entry.action} ·{" "}
                        {actionLogResultLabel[entry.result]}
                        {entry.actorUserId
                          ? ` · usuario ${formatMarketingBlogInspectableToken(entry.actorUserId)}`
                          : ""}
                        {entry.actorCredentialId
                          ? ` · bot ${formatMarketingBlogInspectableToken(entry.actorCredentialId)}`
                          : ""}
                        {entry.revisionId
                          ? ` · rev ${formatMarketingBlogInspectableToken(entry.revisionId)}`
                          : ""}
                      </Text>
                    ))
                  )}
                </Stack>
                <PaginationControls
                  meta={{
                    page: Math.floor(logsOffset / HISTORY_PAGE_SIZE) + 1,
                    pageSize: HISTORY_PAGE_SIZE,
                    totalItems: logs.data.total,
                    totalPages: Math.max(1, Math.ceil(logs.data.total / HISTORY_PAGE_SIZE)),
                  }}
                  onPageChange={(page) => setLogsOffset((page - 1) * HISTORY_PAGE_SIZE)}
                />
              </Card>
            ) : null}
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}