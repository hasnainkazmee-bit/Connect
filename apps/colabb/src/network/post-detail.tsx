import { useEffect, useState } from "react";
import {
  Link,
  useSearchParams,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { ArrowRight } from "lucide-react";
import {
  BackButton,
  NetworkState,
  useNetworkResource,
  postPath,
} from "./common";
import { NetworkPostCard, type PostActions } from "./feed";
import { PostComments } from "./comments";
import type { NetworkBootstrap, NetworkPost } from "./types";
export function PostDetail({
  id,
  username,
  actions,
  bootstrap,
  onBack,
}: {
  id: string;
  username?: string;
  actions: PostActions;
  bootstrap: NetworkBootstrap;
  onBack: () => void;
}) {
  const resource = useNetworkResource<{ post: NetworkPost }>(
    `/posts/${id}${username ? `?company=${encodeURIComponent(username)}` : ""}`,
    bootstrap.viewer.company?.id || "",
  );
  const [params] = useSearchParams();
  const location = useLocation(),
    navigate = useNavigate();
  const [focusRequest, setFocusRequest] = useState(
    params.get("comments") === "1" ? 1 : 0,
  );
  const focusComment = () => setFocusRequest((n) => n + 1);
  const post = resource.data?.post;
  useEffect(() => {
    if (!post || resource.loading || resource.error) return;
    const canonical = postPath(post.id, post.company);
    if (location.pathname !== canonical)
      navigate(canonical + location.search + location.hash, {
        replace: true,
        state: location.state,
      });
  }, [
    post,
    resource.loading,
    resource.error,
    location.pathname,
    location.search,
    location.hash,
    location.state,
    navigate,
  ]);
  return (
    <div
      className={`nw-task-page nw-discussion-page ${post?.community_id ? "nw-discussion-community" : "nw-discussion-company"}`}
    >
      <div className="nw-detail-backbar">
        <BackButton
          onClick={
            post?.community_id
              ? () => actions.onNavigate(`/communities/${post.community_id}`)
              : onBack
          }
        >
          Back to {post?.community_name || "Network"}
        </BackButton>
        <small>The conversation</small>
      </div>
      {resource.loading || resource.error ? (
        <NetworkState
          loading={resource.loading}
          error={resource.error}
          retry={resource.retry}
        />
      ) : (
        post && (
          <div className="nw-discussion-layout">
            <NetworkPostCard
              post={post}
              detail
              actions={{
                ...actions,
                onPost: focusComment,
                onComments: focusComment,
              }}
              onUpdated={(post) => resource.setData({ post })}
            >
              {post.author_id === bootstrap.viewer.id &&
                ["sourcing", "available"].includes(post.kind) && (
                  <div className="nw-source-cta">
                    {post.source_job_id ? (
                      <Link
                        className="nw-button"
                        to={`/jobs/${post.source_job_id}/edit`}
                      >
                        Continue job draft <ArrowRight size={16} />
                      </Link>
                    ) : (
                      <button
                        className="nw-button"
                        onClick={() =>
                          actions.onNavigate(`/posts/${post.id}/job-draft`)
                        }
                      >
                        Create a job from this post <ArrowRight size={16} />
                      </button>
                    )}
                  </div>
                )}
              <PostComments
                key={`${post.id}:${bootstrap.viewer.company?.id || "none"}`}
                post={post}
                viewer={bootstrap.viewer}
                focusRequest={focusRequest}
                onNavigate={actions.onNavigate}
                onRequireAccount={actions.onRequireAccount}
                onCountChange={(delta) =>
                  resource.setData((data) =>
                    data
                      ? {
                          post: {
                            ...data.post,
                            comment_count: Math.max(
                              0,
                              data.post.comment_count + delta,
                            ),
                          },
                        }
                      : data,
                  )
                }
              />
            </NetworkPostCard>
          </div>
        )
      )}
    </div>
  );
}
