import { UploadQueueProvider } from "@/components/crew/upload-queue-provider";

/**
 * Every crew screen shares one photo upload queue, so uploads keep going while the crew member
 * moves between properties. The proxy lets only crew reach /crew.
 */
export default function CrewLayout({ children }: LayoutProps<"/crew">) {
  return <UploadQueueProvider>{children}</UploadQueueProvider>;
}
