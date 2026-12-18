"use client";

import Image from "next/image";
import Link from "next/link";
import CardBox from "@/components/shared/CardBox";

type Crumb = {
  to?: string;
  title: string;
};

interface BreadcrumbCompProps {
  title: string;
  items?: Crumb[];
}

export default function BreadcrumbComp({ title, items = [] }: BreadcrumbCompProps) {
  const crumbs =
    items.length > 0
      ? items
      : [{ to: "/", title: "Home" }, { title }];

  return (
    <CardBox className="mb-6 py-4 bg-lightinfo dark:bg-darkinfo overflow-hidden rounded-3xl border-none !shadow-none dark:!shadow-none">
      <div className="items-center grid grid-cols-12 gap-6">
        <div className="col-span-10">
          <h4 className="font-semibold text-xl text-customdark mb-3">{title}</h4>
          <ol
            className="flex items-center whitespace-nowrap"
            aria-label="Breadcrumb"
          >
            {crumbs.map((item, index) => {
              const isLast = index === crumbs.length - 1;
              return (
                <li key={`${item.title}-${index}`} className="flex items-center">
                  {index > 0 ? (
                    <div className="p-0.5 rounded-full bg-dark dark:bg-darklink mx-2.5 flex items-center" />
                  ) : null}
                  {item.to && !isLast ? (
                    <Link
                      className="opacity-80 text-sm text-charcoal leading-none hover:text-primary"
                      href={item.to}
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span
                      className="flex items-center text-sm text-charcoal leading-none"
                      aria-current={isLast ? "page" : undefined}
                    >
                      {item.title}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="col-span-2 flex justify-center -mb-10">
          <Image
            src="/images/breadcrumb/ChatBc.png"
            alt=""
            className="md:-mb-[31px] -mb-4"
            width={140}
            height={150}
            priority={false}
          />
        </div>
      </div>
    </CardBox>
  );
}
