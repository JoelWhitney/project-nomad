import { useQuery } from '@tanstack/react-query'
import { ServiceSlim } from '../../types/services'
import api from '~/lib/api'

export const useInstalledServices = () =>
  useQuery<ServiceSlim[] | undefined>({
    queryKey: ['installed-services'],
    queryFn: () => api.getSystemServices(),
  })

const useServiceInstalledStatus = (serviceName: string) => {
  const { data, isFetching } = useInstalledServices()
  const isInstalled = data?.some(
    (service) => service.service_name === serviceName && service.installed
  )

  return { isInstalled, loading: isFetching }
}

export default useServiceInstalledStatus
