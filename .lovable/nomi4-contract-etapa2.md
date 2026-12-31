# Contrato Nomi4 Etapa 2 (resumen de trabajo; manda sobre el prompt)
- POST JSON a base+ruta; SubirDocumento multipart (referencia, codigo, archivo PDF <=10485760).
- Exito {success,ambiente,data}; error {success:false,codigo,message}; DATOS_INCOMPLETOS + campos[] documentos[] (strings).
- referencia ^(coach|admon):[0-9a-f-]{36}$
- EstadoPreficha: referencia, estado(pendiente_datos|en_revision|correccion|aprobada|ficha_creada|cancelada), ronda, idEmpleado, actualizadoEn, datos{estado,motivo}, documentos[{codigo,estado,motivo}] (pendiente|recibido|aprobado|rechazado). Sin nombre ni requerido.
- reclutamientoCatalogosPersonales {idPais} -> generos, estadosCiviles, parentescos, tiposCuenta, entidadesPension, bancos, paisesNacimiento [{id,nombre}], departamentos[{id,nombre,municipios[]}], aceptaPaypal, pideMunicipio.
- reclutamientoCrearPreficha {referencia,tipo,idPais,origen{nombre,correo,telefono,puesto,sucursal,fechaInicio},documentos[{codigo,nombre,requerido}]} -> Estado + creada.
- reclutamientoGuardarDatos {referencia,enviar,datos}. ""/null borra; clave desconocida = SOLICITUD_INVALIDA.
  datos: primerNombre* segundoNombre tercerNombre primerApellido* segundoApellido apellidoCasada (50); documentoIdentidad*(20, codigo, min 5 alfanum); identificacionTributaria numeroPension numeroSeguroSocial (45, codigo); idEntidadPension; fechaNacimiento*; idGenero* idEstadoCivil* idPaisNacimiento*; idMunicipio (si pideMunicipio); direccion*(500); telefono*(35); correo*(250); profesion*(45); emergenciaNombre*(250); idParentesco*; emergenciaTelefono*(75); metodoPago* banco|paypal; idBanco idTipoCuenta numeroCuenta(100, codigo); correoPaypal(250).
  texto: una linea sin < > saltos ni emojis. codigo ^[A-Za-z0-9 ./-]+$. telefono ^\+?[0-9 ()-]+$ con >=7 digitos.
  En correccion solo se cambian datos si datos.estado=rechazado; si no, datos:{} con enviar:true.
- reclutamientoEstadoPrefichas {referencias[1..100], incluirDatos} -> {prefichas[], noEncontradas[]}; con incluirDatos y 1 ref: valores (todas las claves), yaGuardados (sensibles enmascaradas: documentoIdentidad numeroCuenta identificacionTributaria numeroPension numeroSeguroSocial; nunca reenviar).
- reclutamientoCancelarPreficha: Etapa 2C, POST JSON {referencia, motivo} corto y fijo, sin notas internas; devuelve EstadoPreficha. FICHA_YA_CREADA conserva la ficha del empleado. Pruebas simuladas, sin llamadas reales ni publicación.
- Secretos aun no apuntan a sandbox: simular; no llamar a Nominas ni publicar.
