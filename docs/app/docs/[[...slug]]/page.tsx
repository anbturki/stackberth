import { flattenTree } from "fumadocs-core/page-tree";
import {
  DocsBody,
  DocsPage,
  MarkdownCopyButton,
  ViewOptionsPopover,
} from "fumadocs-ui/layouts/docs/page";
import { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Masthead } from "@/components/docs/masthead";
import { JsonLd } from "@/components/json-ld";
import { getMDXComponents } from "@/components/mdx";
import { pageMetadata } from "@/lib/metadata";
import { appName, basePath, getPageImageUrl, gitConfig } from "@/lib/shared";
import { source } from "@/lib/source";
import { docsJsonLd } from "@/lib/structured-data";

// The masthead starts at the top edge, so the page's own top padding goes.
const PAGE_CLASS =
  "pt-0 md:pt-0 xl:pt-0 md:in-data-[sidebar-collapsed=true]:pt-0 xl:in-data-[sidebar-collapsed=true]:pt-0";

export default async function Page(props: PageProps<"/docs/[[...slug]]">) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const { body: MDX, toc } = await page.data.load();
  const markdownUrl = `${basePath}/llms.mdx${page.url}.md`;

  const berth = flattenTree(source.getPageTree().children).findIndex(
    (item) => item.url === page.url,
  );

  return (
    <DocsPage
      toc={toc}
      full={page.data.full}
      breadcrumb={{ enabled: false }}
      className={PAGE_CLASS}
    >
      <JsonLd data={docsJsonLd(page)} />
      <Masthead
        title={page.data.title}
        description={page.data.description}
        berth={berth}
      >
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover
          markdownUrl={markdownUrl}
          githubUrl={`https://github.com/${gitConfig.user}/${gitConfig.repo}/blob/${gitConfig.branch}/docs/content/docs/${encodeURI(page.path)}`}
        />
      </Masthead>
      <DocsBody>
        <MDX
          components={getMDXComponents({
            // this allows you to link to other pages with relative file paths
            a: createRelativeLink(source, page),
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(
  props: PageProps<"/docs/[[...slug]]">,
): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const { title, description } = page.data;
  return pageMetadata({
    title: `${title} | ${appName}`,
    description,
    path: page.url,
    image: { path: getPageImageUrl(page).url, alt: `${title}: ${description}` },
    type: "article",
  });
}
