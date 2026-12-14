import { Link } from "react-router-dom";
import { Avatar } from "../identity";
import { uploadNetworkFile } from "./upload";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import Cropper, { type Area } from "react-easy-crop";
import {
  Check,
  CalendarDays,
  ChevronDown,
  BriefcaseBusiness,
  ArrowRight,
  FileText,
  Globe2,
  ImagePlus,
  Info,
  LoaderCircle,
  LockKeyhole,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { usePageGuard } from "../page-navigation";
import { flushSync } from "react-dom";
import { BackButton, CompanyLogo, NetworkState } from "./common";
import {
  networkApi,
  networkDelete,
  networkError,
  networkPatch,
  networkPost,
  networkFileSize,
  networkReadDraft,
} from "./client";
import { MentionInput } from "./mentions";
import { NetworkPostCard } from "./feed";
import { NetworkMedia, networkFileUrl } from "./media";
import type {
  NetworkAttachment,
  NetworkBootstrap,
  NetworkCommunity,
  NetworkDraft,
  NetworkList,
  NetworkPost,
  NetworkPostInput,
  NetworkTopicField,
  ProjectBrief,
} from "./types";
const fresh = (communityId?: string, topicId?: string): NetworkPostInput => ({
  client_id: crypto.randomUUID(),
  community_id: communityId || undefined,
  kind: "post",
  title: "",
  body: "",
  topic_id: topicId || undefined,
  answers: [],
  file_ids: [],
  media_format: "4:5",
  comments_open: true,
});
type Upload = {
  id: string;
  file: File;
  replaces?: string;
  state: "uploading" | "error";
  error?: string;
  progress?: number;
};
export function NetworkComposer({
  draftId,
  editId,
  initialCommunityId,
  initialTopicId,
  initialProject,
  initialPersonal = false,
  bootstrap,
  onBack,
  onPublished,
  onDraftChanged,
  onFile,
}: {
  draftId?: string;
  editId?: string;
  initialCommunityId?: string;
  initialTopicId?: string;
  initialProject?: string;
  initialPersonal?: boolean;
  bootstrap: NetworkBootstrap;
  onBack: () => void;
  onPublished: (post: NetworkPost) => void;
  onDraftChanged: () => void;
  onFile: (f: NetworkAttachment) => void;
}) {
  const [linkedProject, setLinkedProject] = useState<ProjectBrief | null>(null);
  const [showDates, setShowDates] = useState(false);
  const [input, setInput] = useState<NetworkPostInput>(() =>
      fresh(initialCommunityId, initialTopicId),
    ),
    [files, setFiles] = useState<NetworkAttachment[]>([]),
    [uploads, setUploads] = useState<Upload[]>([]),
    [community, setCommunity] = useState<NetworkCommunity | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(false),
    [adjust, setAdjust] = useState<NetworkAttachment | null>(null),
    [selectedMediaIndex, setSelectedMediaIndex] = useState(0),
    [postVersion, setPostVersion] = useState(0),
    [originalTopicLabel, setOriginalTopicLabel] = useState(""),
    [originalPostTypeLabel, setOriginalPostTypeLabel] = useState(""),
    [canEdit, setCanEdit] = useState(true),
    [leaving, setLeaving] = useState(false),
    [dragging, setDragging] = useState(false);
  const version = useRef(0),
    savePromise = useRef<Promise<void>>(Promise.resolve()),
    inputRef = useRef(input),
    ready = useRef(false),
    mounted = useRef(true),
    lastSaved = useRef(""),
    publishing = useRef(false),
    topicDrafts = useRef<Record<string, NetworkPostInput["answers"]>>({}),
    adjustAttempt = useRef(""),
    dragDepth = useRef(0),
    attachmentOrder = useRef(new Map<string, number>()),
    nextAttachmentOrder = useRef(0);
  const dirty =
    !loading &&
    JSON.stringify(input) !== lastSaved.current &&
    !!(
      editId ||
      input.body.trim() ||
      input.title.trim() ||
      input.file_ids.length
    );
  usePageGuard(
    !leaving && dirty,
    !leaving &&
      (busy || saving || uploads.some((u) => u.state === "uploading")),
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    ready.current = false;
    setError("");
    (async () => {
      if (editId) {
        const { post } = await networkApi<{ post: NetworkPost }>(
          `/posts/${editId}`,
          { signal: c.signal },
        );
        setCanEdit(post.can_edit);
        setOriginalTopicLabel(post.topic_label || "");
        setOriginalPostTypeLabel(post.post_type_label || "");
        setPostVersion(post.version);
        setFiles(post.files || []);
        attachmentOrder.current = new Map(
          post.files.map((file, i) => [file.id, i]),
        );
        nextAttachmentOrder.current = post.files.length;
        setInput({
          client_id: post.id,
          personal: !post.company,
          mention_user_ids: post.mentions
            ?.filter((m) => m.kind === "user")
            .map((m) => m.id),
          mention_company_ids: post.mentions
            ?.filter((m) => m.kind === "company")
            .map((m) => m.id),
          community_id: post.community_id || undefined,
          kind: post.kind,
          post_type_id: post.post_type_id,
          post_type_version: post.post_type_version,
          title: post.title,
          body: post.body,
          topic_id: post.topic_id,
          topic_version: post.topic_version,
          answers: post.answers || [],
          file_ids: post.files.map((f) => f.id),
          media_format: post.media_format,
          comments_open: post.comments_open,
          project_id: post.project_id || undefined,
        });
        lastSaved.current = JSON.stringify({
          client_id: post.id,
          personal: !post.company,
          mention_user_ids: post.mentions
            ?.filter((m) => m.kind === "user")
            .map((m) => m.id),
          mention_company_ids: post.mentions
            ?.filter((m) => m.kind === "company")
            .map((m) => m.id),
          community_id: post.community_id || undefined,
          kind: post.kind,
          post_type_id: post.post_type_id,
          post_type_version: post.post_type_version,
          title: post.title,
          body: post.body,
          topic_id: post.topic_id,
          topic_version: post.topic_version,
          answers: post.answers || [],
          file_ids: post.files.map((f) => f.id),
          media_format: post.media_format,
          comments_open: post.comments_open,
        });
      } else if (draftId) {
        const draft = await networkReadDraft(draftId, c.signal);
        if (draft) {
          setInput(draft.body);
          setFiles(draft.files || []);
          attachmentOrder.current = new Map(
            draft.body.file_ids.map((id, i) => [id, i]),
          );
          nextAttachmentOrder.current = draft.body.file_ids.length;
          version.current = draft.version;
          lastSaved.current = JSON.stringify(draft.body);
        } else {
          const start = fresh(initialCommunityId, initialTopicId);
          if (!initialCommunityId && !initialProject && (initialPersonal || !bootstrap.viewer.can_publish)) start.personal = true;
          if (initialProject === "new") start.project_details = {};
          else if (initialProject) start.project_id = initialProject;
          setInput(start);
          inputRef.current = start;
        }
      }
    })()
      .catch((e) => {
        if (!c.signal.aborted) setError(networkError(e));
      })
      .finally(() => {
        if (!c.signal.aborted) {
          setLoading(false);
          ready.current = true;
        }
      });
    return () => c.abort();
  }, [draftId, editId]);
  useEffect(() => {
    if (!input.project_id) {
      setLinkedProject(null);
      return;
    }
    const controller = new AbortController();
    networkApi<{ project: ProjectBrief }>(`/work/${input.project_id}`, {
      signal: controller.signal,
    })
      .then(({ project }) => {
        if (!controller.signal.aborted) {
          setLinkedProject(project);
          setInput((v) => ({ ...v, media_format: project.media_format }));
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(networkError(e));
      });
    return () => controller.abort();
  }, [input.project_id]);
  useEffect(() => {
    if (!input.community_id) {
      setCommunity(null);
      return;
    }
    const c = new AbortController();
    setCommunity(null);
    networkApi<{ community: NetworkCommunity }>(
      `/communities/${input.community_id}`,
      { signal: c.signal },
    )
      .then((r) => setCommunity(r.community))
      .catch((e) => {
        if (!c.signal.aborted) setError(networkError(e));
      });
    return () => c.abort();
  }, [input.community_id]);
  const save = useCallback(
    async (body: NetworkPostInput) => {
      if (
        publishing.current ||
        editId ||
        !draftId ||
        !ready.current ||
        (!body.body.trim() &&
          !body.title.trim() &&
          !body.file_ids.length &&
          version.current === 0) ||
        lastSaved.current === JSON.stringify(body)
      )
        return;
      savePromise.current = savePromise.current
        .catch(() => {})
        .then(async () => {
          if (lastSaved.current === JSON.stringify(body)) return;
          setSaving(true);
          try {
            const r = await networkApi<{ draft: NetworkDraft }>(
              `/drafts/${draftId}`,
              {
                method: "PUT",
                body: JSON.stringify({ version: version.current, body }),
              },
            );
            version.current = r.draft.version;
            lastSaved.current = JSON.stringify(body);
            if (mounted.current) {
              setSaved(true);
              onDraftChanged();
            }
          } catch (e) {
            if (mounted.current)
              setError(`Your draft couldn’t be saved. ${networkError(e)}`);
            throw e;
          } finally {
            if (mounted.current) setSaving(false);
          }
        });
      return savePromise.current;
    },
    [draftId, editId],
  );
  useEffect(() => {
    inputRef.current = input;
    if (!ready.current || loading || editId) return;
    setSaved(lastSaved.current === JSON.stringify(input));
    const timer = window.setTimeout(() => {
      void save(input).catch(() => {});
    }, 900);
    return () => clearTimeout(timer);
  }, [input, loading, save]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (
        uploads.length ||
        (lastSaved.current !== JSON.stringify(inputRef.current) &&
          inputRef.current.body.trim())
      ) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [uploads.length]);
  const update = (patch: Partial<NetworkPostInput>) =>
    setInput((v) => ({ ...v, ...patch }));
  const topic = community?.topics.find((t) => t.id === input.topic_id);
  const postTypes = community?.post_types || [];
  const postType = postTypes.find((t) => t.id === input.post_type_id);
  const missingPostType =
    !!community && !editId && !!input.post_type_id && !postType;
  useEffect(() => {
    if (editId || !community) return;
    if (
      postType &&
      (input.post_type_version !== postType.version ||
        input.kind !== postType.kind)
    ) {
      update({ post_type_version: postType.version, kind: postType.kind });
    } else if (!input.post_type_id && input.kind !== "post") {
      update({ kind: "post" });
    }
  }, [
    community?.id,
    postType?.id,
    postType?.version,
    input.post_type_id,
    editId,
  ]);
  const fields: NetworkTopicField[] = editId
    ? input.answers.map((answer) => {
        const current = topic?.fields.find((f) => f.id === answer.field_id);
        return {
          ...current,
          id: answer.field_id,
          label: answer.label || current?.label || "Detail",
          type:
            (answer.type as NetworkTopicField["type"]) ||
            current?.type ||
            "text",
          unit: answer.unit ?? current?.unit,
          required: current?.required || false,
          options:
            current?.type === "select"
              ? [...new Set([...(current.options || []), answer.value])]
              : current?.options,
        };
      })
    : topic?.fields || [];
  useEffect(() => {
    if (topic && input.topic_version !== topic.version && !editId)
      update({ topic_version: topic.version });
  }, [topic?.id, topic?.version]);
  async function uploadFile(
    file: File,
    id: string = crypto.randomUUID(),
    replaces?: string,
  ) {
    const video = ["video/mp4", "video/webm"].includes(file.type);
    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf",
        "video/mp4",
        "video/webm",
      ].includes(file.type) ||
      (!video && file.size > 12 * 1024 * 1024) ||
      file.size === 0
    ) {
      setError(
        `${file.name}: choose a JPG, PNG, WebP or PDF up to 12 MB, or an MP4/WebM video. The file must not be empty.`,
      );
      return;
    }
    // Reserve the album position before the request starts. Retries and photo
    // adjustments keep their original place in the carousel.
    if (!attachmentOrder.current.has(id)) {
      attachmentOrder.current.set(
        id,
        (replaces ? attachmentOrder.current.get(replaces) : undefined) ??
          nextAttachmentOrder.current++,
      );
    }
    setUploads((rows) => [
      ...rows.filter((r) => r.id !== id),
      { id, file, replaces, state: "uploading" },
    ]);
    try {
      const r = await uploadNetworkFile(
        file,
        id,
        input.community_id,
        (progress) => {
          setUploads((rows) =>
            rows.map((row) => (row.id === id ? { ...row, progress } : row)),
          );
        },
        input.personal,
      );
      attachmentOrder.current.set(r.file.id, attachmentOrder.current.get(id)!);
      const position = (fileId: string) =>
        attachmentOrder.current.get(fileId) ?? Number.MAX_SAFE_INTEGER;
      setFiles((rows) =>
        [
          ...rows.filter(
            (item) => item.id !== replaces && item.id !== r.file.id,
          ),
          r.file,
        ].sort((a, b) => position(a.id) - position(b.id)),
      );
      setInput((v) => ({
        ...v,
        file_ids: [
          ...v.file_ids.filter(
            (fileId) => fileId !== replaces && fileId !== r.file.id,
          ),
          r.file.id,
        ].sort((a, b) => position(a) - position(b)),
      }));
      setUploads((rows) => rows.filter((r) => r.id !== id));
      return r.file;
    } catch (e) {
      setUploads((rows) =>
        rows.map((r) =>
          r.id === id ? { ...r, state: "error", error: networkError(e) } : r,
        ),
      );
    }
  }
  async function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    setError("");
    const chosen = Array.from(list);
    if (
      (chosen.some((file) => file.type.startsWith("video/")) &&
        (chosen.length !== 1 || files.length > 0 || uploads.length > 0)) ||
      files.some((file) => file.mime_type.startsWith("video/"))
    ) {
      setError("A video must be the only attachment on a post.");
      return;
    }
    if (chosen.length + files.length + uploads.length > 10) {
      setError("You can add up to 10 photos and documents to a post.");
      return;
    }
    for (const file of chosen) await uploadFile(file);
  }
  async function removeFile(file: NetworkAttachment) {
    setSelectedMediaIndex(0);
    setFiles((rows) => rows.filter((f) => f.id !== file.id));
    setInput((v) => ({
      ...v,
      file_ids: v.file_ids.filter((id) => id !== file.id),
    }));
  }
  async function close() {
    if (editId) {
      onBack();
      return;
    }
    setError("");
    try {
      await save(inputRef.current);
      await savePromise.current;
      flushSync(() => setLeaving(true));
      onBack();
    } catch {
      /* Leave the written draft on screen so it can be retried. */
    }
  }
  async function publish(e: FormEvent) {
    e.preventDefault();
    if (uploads.length) return;
    publishing.current = true;
    setBusy(true);
    setError("");
    try {
      await savePromise.current;
      const payload = {
        ...input,
        body: input.body.trim(),
        title: input.title.trim(),
        draft_id: draftId,
        draft_version: version.current,
      };
      const r = editId
        ? await networkPatch<{ post: NetworkPost }>(`/posts/${editId}`, {
            ...payload,
            file_ids: undefined,
            version: postVersion,
          })
        : await networkPost<{ post: NetworkPost }>("/posts", payload);
      lastSaved.current = JSON.stringify(input);
      flushSync(() => setLeaving(true));
      onDraftChanged();
      onPublished(r.post);
    } catch (e) {
      publishing.current = false;
      setError(networkError(e));
    } finally {
      setBusy(false);
    }
  }
  const viewer = bootstrap.viewer;
  const personal = !!input.personal;
  const postingName = personal ? viewer.name : viewer.company?.name;
  const canChoose = viewer.can_publish && viewer.can_post_personally && !input.community_id &&
    !input.project_id && !input.project_details && !editId && !version.current && !saving && !busy && !files.length && !uploads.length && !dirty;
  const permitted = editId
    ? canEdit
    : input.community_id
      ? community?.can_post
      : personal ? viewer.can_post_personally && viewer.profile_public !== false : viewer.can_publish;
  const simplePost = !input.community_id;
  const visualFiles = files.filter((file) =>
    /^(image|video)\//.test(file.mime_type),
  );
  const hasVideo = visualFiles.some((file) =>
    file.mime_type.startsWith("video/"),
  );
  const selectedVisualFile =
    visualFiles[Math.min(selectedMediaIndex, visualFiles.length - 1)];
  const activeUpload = uploads.find((upload) => upload.state === "uploading");
  function openAttachedFile(file: NetworkAttachment) {
    if (editId) {
      onFile(file);
      return;
    }
    void save(inputRef.current)
      .then(() => {
        flushSync(() => setLeaving(true));
        onFile(file);
      })
      .catch(() => {});
  }
  if (adjust)
    return (
      <ImageAdjustment
        file={adjust}
        format={input.media_format}
        onBack={() => setAdjust(null)}
        onSave={async (blob) => {
          const replacement = new File(
            [blob],
            adjust.name.replace(/\.[^.]+$/, ".jpg"),
            { type: "image/jpeg" },
          );
          const uploaded = await uploadFile(
            replacement,
            adjustAttempt.current || crypto.randomUUID(),
            adjust.id,
          );
          if (!uploaded)
            throw new Error(
              "The adjusted photo could not be uploaded. Your original photo is safe. Please try again.",
            );
          setAdjust(null);
        }}
      />
    );
  if (loading)
    return (
      <div className="nw-task-page">
        <NetworkState loading />
      </div>
    );
  return (
    <div
      className={`nw-task-page nw-compose-page${simplePost ? " nw-compose-simple" : ""}${input.project_details || input.project_id ? " nw-compose-work" : ""}`}
    >
      <BackButton onClick={close} />
      {!simplePost && (
        <div className="nw-section-heading">
          <h1>
            {editId
              ? "Edit post"
              : input.community_id
                ? "Start a conversation"
                : `Share something from ${bootstrap.viewer.company?.name || "your company"}`}
          </h1>
          <p>
            {input.community_id
              ? "Give the community a clear starting point."
              : "Good work, a useful idea, a question for your industry."}
          </p>
        </div>
      )}
      {!permitted ? (
        <NetworkState
          title={
            input.community_id
              ? "Join this community to post"
              : personal ? (viewer.email_verified ? "Your profile is private" : "Verify your email") : "Company publishing access needed"
          }
        >
          <p>
            {input.community_id
              ? "Your draft stays saved. Join the community to take part."
              : personal ? (viewer.email_verified ? "Make your profile public to share posts under your name." : "Confirm your email before sharing a post.") :
                "A company owner or administrator can publish on behalf of your company."}
          </p>
          {personal && <Link className="nw-button" to={viewer.email_verified ? "/account/profile" : "/account"}>
            {viewer.email_verified ? "Edit profile" : "Go to account"}</Link>}
          {input.community_id && (
            <button className="nw-button" onClick={onBack}>
              Back to community
            </button>
          )}
          {error && <p className="nw-error">{error}</p>}
        </NetworkState>
      ) : (
        <div
          className={`nw-compose-grid${simplePost ? " nw-compose-grid-simple" : ""}`}
        >
          <form
            className={`nw-compose-card${simplePost ? " nw-compose-card-simple" : ""}${dragging ? " nw-compose-dragging" : ""}`}
            onSubmit={publish}
            onDragEnter={(e) => {
              if (e.dataTransfer.types.includes("Files")) {
                dragDepth.current += 1;
                setDragging(true);
              }
            }}
            onDragLeave={() => {
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (!dragDepth.current) setDragging(false);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              dragDepth.current = 0;
              setDragging(false);
              if (!editId) void addFiles(e.dataTransfer.files);
            }}
            onPaste={(e) => {
              if (!editId && e.clipboardData.files.length) {
                e.preventDefault();
                void addFiles(e.clipboardData.files);
              }
            }}
          >
            <header className="nw-compose-identity">
              {personal ? <Avatar name={viewer.name} imageUrl={viewer.avatar_url} className="nw-person-avatar" /> :
                <CompanyLogo company={viewer.company} size={46} />}
              <div>
                {canChoose ? (
                  <div className="nw-post-as">
                    <strong aria-hidden="true">{postingName}</strong>
                    <ChevronDown size={15} aria-hidden="true" />
                    <select
                      aria-label="Post as"
                      value={personal ? "personal" : "company"}
                      onChange={(event) => {
                        const asPerson = event.currentTarget.value === "personal";
                        setInput((current) => ({ ...current, personal: asPerson }));
                      }}
                    >
                      <option value="company">{viewer.company?.name}</option>
                      <option value="personal">{viewer.name}</option>
                    </select>
                  </div>
                ) : (
                  <strong>{postingName}</strong>
                )}
                {community && <small>In {community.name}</small>}
              </div>
            </header>
            {linkedProject && (
              <div className="work-compose-context">
                <BriefcaseBusiness size={17} />
                <div>
                  <small>PROJECT UPDATE</small>
                  <strong>{linkedProject.name}</strong>
                </div>
              </div>
            )}
            {community && (
              <div className="nw-compose-topic">
                <div className="nw-field-grid">
                  {(postTypes.length > 0 ||
                    input.post_type_id ||
                    originalPostTypeLabel) && (
                    <label className="nw-field">
                      Post type (optional)
                      <select
                        disabled={!!editId}
                        value={input.post_type_id || ""}
                        onChange={(e) => {
                          const selected = postTypes.find(
                            (t) => t.id === e.target.value,
                          );
                          update({
                            post_type_id: selected?.id,
                            post_type_version: selected?.version,
                            kind: selected?.kind || "post",
                          });
                        }}
                        aria-invalid={missingPostType || undefined}
                        aria-describedby={
                          missingPostType
                            ? "network-post-type-unavailable"
                            : undefined
                        }
                      >
                        <option value="">
                          {editId && originalPostTypeLabel
                            ? originalPostTypeLabel
                            : "No post type"}
                        </option>
                        {input.post_type_id && (editId || !postType) && (
                          <option value={input.post_type_id}>
                            {originalPostTypeLabel ||
                              "Post type no longer available"}
                          </option>
                        )}
                        {postTypes
                          .filter((t) => !editId || t.id !== input.post_type_id)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                      </select>
                      {missingPostType && (
                        <small
                          className="nw-error"
                          id="network-post-type-unavailable"
                        >
                          The host removed this post type. Choose another type
                          or select “No post type”.
                        </small>
                      )}
                    </label>
                  )}
                  <label className="nw-field">
                    Topic {community.require_topic ? "" : "(optional)"}
                    <select
                      disabled={!!editId}
                      required={community.require_topic}
                      value={input.topic_id || ""}
                      onChange={(e) => {
                        if (input.topic_id)
                          topicDrafts.current[input.topic_id] = input.answers;
                        const t = community.topics.find(
                          (t) => t.id === e.target.value,
                        );
                        update({
                          topic_id: t?.id,
                          topic_version: t?.version,
                          answers: t ? topicDrafts.current[t.id] || [] : [],
                        });
                      }}
                    >
                      <option value="">Choose a topic</option>
                      {editId && input.topic_id && !topic && (
                        <option value={input.topic_id}>
                          {originalTopicLabel || "Original topic"}
                        </option>
                      )}
                      {community.topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}
            <div className="nw-compose-write">
              {input.project_details && (
                <input
                  className="work-title-input"
                  type="text"
                  aria-label="Project title"
                  placeholder="Project title"
                  required
                  maxLength={150}
                  value={input.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
              )}
              {!simplePost && (
                <label className="nw-field">
                  <span>
                    {input.community_id ? (
                      "Give your discussion a title"
                    ) : (
                      <>
                        A short headline <small>Optional</small>
                      </>
                    )}
                  </span>
                  <input
                    required={!!input.community_id}
                    maxLength={140}
                    placeholder={
                      input.community_id
                        ? "What would you like to discuss?"
                        : "What would you like to share?"
                    }
                    value={input.title}
                    onChange={(e) => update({ title: e.target.value })}
                  />
                </label>
              )}
              <label
                className={`nw-compose-label${simplePost ? " nw-visually-hidden" : ""}`}
                htmlFor="network-compose-body"
              >
                {input.community_id ? "Details" : "Caption"}
              </label>
              <MentionInput
                id="network-compose-body"
                value={input.body}
                onChange={(body) => update({ body })}
                onMention={(id, kind) =>
                  update(
                    kind === "user"
                      ? {
                          mention_user_ids: [
                            ...new Set([...(input.mention_user_ids || []), id]),
                          ],
                        }
                      : {
                          mention_company_ids: [
                            ...new Set([
                              ...(input.mention_company_ids || []),
                              id,
                            ]),
                          ],
                        },
                  )
                }
                communityId={input.community_id}
                placeholder={
                  input.community_id
                    ? "Ask a question, share a need or start a conversation…"
                    : input.project_details
                      ? "Describe your project…"
                      : input.project_id
                        ? "What’s new on this project?"
                        : "Write a caption…"
                }
                rows={simplePost ? 1 : 5}
                autoGrow={simplePost}
                required
                maxLength={10000}
              />
            </div>
            {input.project_details && (
              <div className="work-compose-dates">
                <button
                  type="button"
                  aria-expanded={showDates}
                  onClick={() => setShowDates((v) => !v)}
                >
                  <CalendarDays size={15} />
                  {input.project_details.start_date ||
                  input.project_details.end_date
                    ? "Project dates"
                    : "Add dates"}
                  <small>Optional</small>
                </button>
                {showDates && (
                  <div>
                    <label>
                      Start date
                      <input
                        type="date"
                        value={input.project_details.start_date || ""}
                        onChange={(e) =>
                          update({
                            project_details: {
                              ...input.project_details,
                              start_date: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                    <label>
                      End date
                      <input
                        type="date"
                        min={input.project_details.start_date}
                        value={input.project_details.end_date || ""}
                        onChange={(e) =>
                          update({
                            project_details: {
                              ...input.project_details,
                              end_date: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
            {community && (
              <div className="nw-compose-fields">
                {" "}
                {fields.length > 0 && (
                  <section className="nw-topic-fields">
                    <header>
                      <h2>
                        {editId
                          ? originalTopicLabel || topic?.label
                          : topic?.label}{" "}
                        details
                      </h2>
                      <small>
                        Help people respond with the right information.
                      </small>
                    </header>
                    <div className="nw-field-grid">
                      {fields.map((field) => (
                        <TopicInput
                          key={field.id}
                          field={field}
                          value={
                            input.answers.find((a) => a.field_id === field.id)
                              ?.value || ""
                          }
                          onChange={(value) =>
                            update({
                              answers: [
                                ...input.answers.filter(
                                  (a) => a.field_id !== field.id,
                                ),
                                {
                                  ...input.answers.find(
                                    (a) => a.field_id === field.id,
                                  ),
                                  field_id: field.id,
                                  value,
                                },
                              ],
                            })
                          }
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
            {(files.length > 0 || (simplePost && !editId)) && (
              <div
                className={`nw-compose-media${simplePost ? " nw-compose-media-simple" : ""}`}
              >
                {simplePost && !editId && visualFiles.length === 0 && (
                  <label className="nw-media-dropzone">
                    <span className="nw-media-dropzone-icon">
                      {activeUpload ? (
                        <LoaderCircle size={30} className="nw-spin" />
                      ) : (
                        <ImagePlus size={30} strokeWidth={1.5} />
                      )}
                    </span>
                    <strong>
                      {activeUpload
                        ? `Uploading${activeUpload.progress ? ` · ${activeUpload.progress}%` : "…"}`
                        : "Upload image or video"}
                    </strong>
                    <span>Drag and drop here, or click to choose a file</span>
                    <small>JPG, PNG, WebP, MP4 or WebM</small>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                      multiple
                      onChange={(e) => {
                        void addFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                {visualFiles.length > 0 && (
                  <div className="nw-compose-media-frame">
                    <NetworkMedia
                      key={visualFiles.map((file) => file.id).join(":")}
                      files={visualFiles}
                      format={input.media_format}
                      onIndexChange={setSelectedMediaIndex}
                      imageActionLabel={
                        simplePost && !editId
                          ? (file) => `Adjust crop of ${file.name}`
                          : undefined
                      }
                      onOpen={(file) => {
                        if (
                          simplePost &&
                          !editId &&
                          file.mime_type.startsWith("image/")
                        ) {
                          adjustAttempt.current = crypto.randomUUID();
                          setAdjust(file);
                          return;
                        }
                        openAttachedFile(file);
                      }}
                    />
                    {simplePost && !editId && selectedVisualFile && (
                      <button
                        type="button"
                        className="nw-media-remove"
                        onClick={() => removeFile(selectedVisualFile)}
                        aria-label={`Remove ${selectedVisualFile.name}`}
                        title="Remove media"
                      >
                        <X size={18} />
                      </button>
                    )}
                    {simplePost &&
                      !editId &&
                      selectedVisualFile?.mime_type.startsWith("image/") && (
                        <button
                          type="button"
                          className="nw-media-adjust"
                          aria-label={`Adjust crop of ${selectedVisualFile.name}`}
                          title="Adjust crop"
                          onClick={() => {
                            adjustAttempt.current = crypto.randomUUID();
                            setAdjust(selectedVisualFile);
                          }}
                        >
                          <Pencil size={17} />
                        </button>
                      )}
                    {!hasVideo && !input.project_id && (
                      <div
                        className="nw-ratio-toggle"
                        role="group"
                        aria-label="Image shape"
                      >
                        {(["4:5", "1:1"] as const).map((ratio) => (
                          <button
                            type="button"
                            key={ratio}
                            aria-pressed={input.media_format === ratio}
                            onClick={() => update({ media_format: ratio })}
                          >
                            {ratio}
                          </button>
                        ))}
                      </div>
                    )}
                    {!editId && !hasVideo && files.length < 10 && (
                      <label
                        className="nw-media-add"
                        aria-label="Add another image"
                      >
                        <ImagePlus size={17} />
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          onChange={(e) => {
                            void addFiles(e.target.files);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>
                )}
                {files.some((file) => file.mime_type === "application/pdf") && (
                  <NetworkMedia
                    files={files.filter(
                      (file) => file.mime_type === "application/pdf",
                    )}
                    onOpen={openAttachedFile}
                  />
                )}
                {!editId && (
                  <>
                    {!simplePost && files.length > 0 && (
                      <div className="nw-attachment-manager">
                        {files.map((file) => (
                          <div key={file.id}>
                            {simplePost &&
                              file.mime_type.startsWith("image/") && (
                                <img
                                  className="nw-attachment-thumb"
                                  src={networkFileUrl(file)}
                                  alt=""
                                />
                              )}
                            <span>
                              {file.name}
                              <small>{networkFileSize(file.size_bytes)}</small>
                            </span>
                            {file.mime_type.startsWith("image/") && (
                              <button
                                type="button"
                                className="nw-text"
                                onClick={() => {
                                  adjustAttempt.current = crypto.randomUUID();
                                  setAdjust(file);
                                }}
                              >
                                <Pencil size={14} />
                                Adjust
                              </button>
                            )}
                            <button
                              type="button"
                              className="nw-icon"
                              onClick={() => removeFile(file)}
                              aria-label={`Remove ${file.name}`}
                            >
                              <X size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {uploads.map((upload) => (
              <div className="nw-upload-state" key={upload.id}>
                {upload.state === "uploading" ? (
                  <LoaderCircle size={18} className="nw-spin" />
                ) : (
                  <Info size={18} />
                )}
                <span>
                  {upload.file.name}
                  <small>
                    {upload.state === "uploading"
                      ? `Uploading${upload.progress ? ` · ${upload.progress}%` : "…"}`
                      : upload.error}
                  </small>
                </span>
                {upload.state === "error" && (
                  <>
                    <button
                      type="button"
                      className="nw-text"
                      onClick={() =>
                        uploadFile(upload.file, upload.id, upload.replaces)
                      }
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      className="nw-icon"
                      aria-label="Remove failed upload"
                      onClick={() =>
                        setUploads((p) => p.filter((u) => u.id !== upload.id))
                      }
                    >
                      <X size={16} />
                    </button>
                  </>
                )}
              </div>
            ))}
            {!editId && !simplePost ? (
              <div className="nw-compose-add">
                <label className="nw-upload">
                  <ImagePlus size={20} />
                  <span>Add photos, video or documents</span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf"
                    onChange={(e) => {
                      void addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
                <details>
                  <summary>
                    <Info size={15} />
                    Image guide
                  </summary>
                  <p>
                    Portrait: 1080 × 1350 px. Square: 1080 × 1080 px. Landscape:
                    1080 × 566 px. Tall portrait: 1080 × 1440 px.
                  </p>
                  <p>
                    Choose one frame for your album. Adjust each photo before
                    posting. JPG, PNG, WebP or PDF · 12 MB per file · Up to 10
                    files, or one MP4/WebM video. Large videos upload in parts
                    and can be retried without starting over.
                  </p>
                </details>
              </div>
            ) : editId && !simplePost ? (
              <p className="nw-edit-boundary">
                Your attached files stay unchanged when editing this post.
              </p>
            ) : null}
            {error && (
              <p role="alert" className="nw-error">
                {error}
              </p>
            )}
            <footer className="nw-compose-footer">
              <div>
                {!simplePost && (
                  <span>
                    {community?.visibility === "private" ? (
                      <LockKeyhole size={15} />
                    ) : (
                      <Globe2 size={15} />
                    )}{" "}
                    {community
                      ? `In ${community.name}`
                      : "On your company profile and in Network"}
                  </span>
                )}
                <small role="status">
                  {editId
                    ? "Your changes update the existing post."
                    : saving
                      ? "Saving draft…"
                      : saved
                        ? input.project_details || input.project_id ? "Saved" : "Draft saved"
                        : input.project_details || input.project_id
                          ? "Draft"
                          : simplePost ? "" : "Your draft saves as you write."}
                </small>
              </div>
              <div className="nw-actions">
                <button
                  type="button"
                  className="nw-button nw-quiet"
                  disabled={busy || saving}
                  onClick={() => {
                    if (editId) close();
                    else void save(inputRef.current).catch(() => {});
                  }}
                >
                  {editId ? "Close" : "Save draft"}
                </button>
                <button
                  className="nw-button nw-primary"
                  disabled={
                    busy ||
                    uploads.length > 0 ||
                    missingPostType ||
                    !input.body.trim() ||
                    (!!input.project_details &&
                      input.title.trim().length < 2) ||
                    (!!input.project_id && !linkedProject) ||
                    (!!input.community_id && !input.title.trim())
                  }
                >
                  {busy
                    ? "Posting…"
                    : editId
                      ? "Save changes"
                      : input.project_details
                        ? "Post project"
                        : input.project_id
                          ? "Post update"
                          : simplePost
                            ? "Post"
                            : "Publish post"}
                  <ArrowRight size={16} />
                </button>
              </div>
            </footer>
          </form>
          {!simplePost && bootstrap.viewer.id && (
            <aside className="nw-live-preview">
              <header>
                <strong>Your post, as people will see it</strong>
              </header>
              <div inert>
                <NetworkPostCard
                  detail={false}
                  post={{
                    id: input.client_id,
                    version: 1,
                    kind: input.kind,
                    company_id: personal ? null : viewer.company?.id || null,
                    company: personal ? null : viewer.company,
                    author: {
                      id: bootstrap.viewer.id,
                      name: bootstrap.viewer.name,
                    },
                    author_id: bootstrap.viewer.id,
                    community_id: input.community_id,
                    community_name: community?.name,
                    topic_label: topic?.label,
                    post_type_label: postType?.label,
                    title: input.title,
                    body:
                      input.body ||
                      "Your message will appear here as you write.",
                    files,
                    answers: input.answers.map((answer) => ({
                      ...answer,
                      label:
                        topic?.fields.find(
                          (field) => field.id === answer.field_id,
                        )?.label || answer.label,
                      unit: topic?.fields.find(
                        (field) => field.id === answer.field_id,
                      )?.unit,
                    })),
                    created_at: new Date().toISOString(),
                    comments_open: input.comments_open,
                    sourcing_status: "open",
                    reaction_count: 0,
                    comment_count: 0,
                    liked: false,
                    saved: false,
                    can_edit: false,
                    can_delete: false,
                    can_comment: false,
                    media_format: input.media_format,
                  }}
                  actions={{
                    onPost: () => {},
                    onFile: () => {},
                    onNavigate: () => {},
                  }}
                />
              </div>
              <p>
                Photos, details and attachments update as you add them. Only you
                can see this draft.
              </p>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
function TopicInput({
  field,
  value,
  onChange,
}: {
  field: NetworkTopicField;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="nw-field">
      <span>
        {field.label}
        {!field.required && <small>Optional</small>}
      </span>
      {field.type === "select" ? (
        <select
          required={field.required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Choose an option</option>
          {(field.options || []).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : (
        <div className={field.unit ? "nw-unit-field" : ""}>
          <input
            required={field.required}
            type={field.type}
            min={field.min}
            step={field.step || "any"}
            placeholder={field.placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          {field.unit && <span>{field.unit}</span>}
        </div>
      )}
    </label>
  );
}
function ImageAdjustment({
  file,
  format,
  onBack,
  onSave,
}: {
  file: NetworkAttachment;
  format: NetworkPost["media_format"];
  onBack: () => void;
  onSave: (blob: Blob) => Promise<void>;
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 }),
    [zoom, setZoom] = useState(1),
    [area, setArea] = useState<Area | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [mode, setMode] = useState<"crop" | "fit">("crop");
  const [a, b] = format.split(":").map(Number);
  async function save() {
    if (!area && mode === "crop") return;
    setBusy(true);
    setError("");
    try {
      const img = new Image();
      img.src = networkFileUrl(file);
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = Math.round(1080 / (a / b));
      const context = canvas.getContext("2d");
      if (!context)
        throw new Error("Your browser couldn’t prepare this image.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (mode === "fit") {
        const scale = Math.min(
            canvas.width / img.naturalWidth,
            canvas.height / img.naturalHeight,
          ),
          w = img.naturalWidth * scale,
          h = img.naturalHeight * scale;
        context.drawImage(
          img,
          (canvas.width - w) / 2,
          (canvas.height - h) / 2,
          w,
          h,
        );
      } else if (area)
        context.drawImage(
          img,
          area.x,
          area.y,
          area.width,
          area.height,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.94),
      );
      if (!blob) throw new Error("Your browser couldn’t save this image.");
      await onSave(blob);
    } catch (e) {
      setError(networkError(e));
      setBusy(false);
    }
  }
  return (
    <div className="nw-task-page nw-adjust-page">
      <BackButton onClick={onBack}>Back to post</BackButton>
      <div className="nw-section-heading">
        <h1>Adjust photo</h1>
        <p>
          {mode === "fit"
            ? `The whole photo fits inside the ${format} frame. Extra space stays white.`
            : "Move the photo to choose what stays in the frame."}
        </p>
      </div>
      <div className="nw-image-modes">
        <label>
          <input
            type="radio"
            checked={mode === "crop"}
            onChange={() => setMode("crop")}
          />
          Crop to frame
        </label>
        <label>
          <input
            type="radio"
            checked={mode === "fit"}
            onChange={() => setMode("fit")}
          />
          Fit whole photo
        </label>
      </div>
      <div
        className={`nw-crop-stage${mode === "fit" ? " nw-crop-stage-fit" : ""}`}
      >
        {mode === "fit" ? (
          <div
            className="nw-fit-frame"
            style={{ "--nw-fit-ratio": a / b } as CSSProperties}
          >
            <img
              className="nw-fit-preview"
              src={networkFileUrl(file)}
              alt={file.name}
            />
          </div>
        ) : (
          <Cropper
            image={networkFileUrl(file)}
            crop={crop}
            zoom={zoom}
            aspect={a / b}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, pixels) => setArea(pixels)}
            zoomWithScroll={false}
            showGrid
          />
        )}
      </div>
      {mode === "crop" && (
        <label className="nw-zoom">
          Zoom
          <input
            type="range"
            min="1"
            max="3"
            step="0.05"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
        </label>
      )}
      {error && <p className="nw-error">{error}</p>}
      <div className="nw-actions">
        <button className="nw-button" disabled={busy} onClick={onBack}>
          Cancel
        </button>
        <button
          className="nw-button nw-primary"
          disabled={busy || (!area && mode === "crop")}
          onClick={save}
        >
          {busy ? "Saving photo…" : "Use this photo"}
          <Check size={17} />
        </button>
      </div>
    </div>
  );
}
