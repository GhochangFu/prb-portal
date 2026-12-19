export interface RemovableContainer {
  stop(): Promise<unknown>;
}

export async function removeContainer(container: RemovableContainer): Promise<void> {
  await container.stop();
}
